import * as FileSystem from 'expo-file-system/legacy';
import * as Network from 'expo-network';
import { installModel, MODEL_DIR } from './llm';

/**
 * The recommended model, downloaded from Hugging Face inside the app.
 * The URL is pinned to one revision of the repository, so the file and its
 * size never change under us, and the size check below can be exact.
 */
export const RECOMMENDED_MODEL = {
  name: 'Qwen2.5 1.5B Instruct',
  url: 'https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/91cad51170dc346986eccefdc2dd33a9da36ead9/qwen2.5-1.5b-instruct-q4_k_m.gguf',
  bytes: 1_117_320_736,
};

const PART_PATH = `${MODEL_DIR}download.part`;
// Room left over after the download, so the phone is not filled to the brim.
const SPARE_BYTES = 200 * 1024 * 1024;
// Every GGUF file starts with the four bytes "GGUF".
const GGUF_MAGIC_BASE64 = 'R0dVRg==';

export type WaitReason = 'wifi' | 'offline';

export type DownloadState =
  /** written: bytes kept from an unfinished earlier download, which the next start resumes. */
  | { phase: 'idle'; written: number }
  | { phase: 'downloading'; written: number }
  | { phase: 'waiting'; written: number; reason: WaitReason }
  | { phase: 'installing'; written: number }
  | { phase: 'done'; written: number }
  | { phase: 'failed'; written: number; message: string };

let state: DownloadState = { phase: 'idle', written: 0 };
const listeners = new Set<(next: DownloadState) => void>();
let task: FileSystem.DownloadResumable | null = null;
// Goes up on every start, pause and cancel, so the result of an older attempt is ignored.
let attempt = 0;
let allowCellular = false;
let networkWatch: { remove(): void } | null = null;
let lastProgressAt = 0;
// A pause still closing its request; a new run waits for it, so two requests never write the file at once.
let pausing: Promise<unknown> | null = null;

function setState(next: DownloadState) {
  state = next;
  listeners.forEach((listener) => listener(next));
}

export function getDownloadState(): DownloadState {
  return state;
}

export function subscribeDownload(listener: (next: DownloadState) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

async function partSize(): Promise<number> {
  const info = await FileSystem.getInfoAsync(PART_PATH);
  return info.exists && !info.isDirectory ? info.size : 0;
}

export type Connection = 'unmetered' | 'metered' | 'offline';

function connectionOf(net: Network.NetworkState): Connection {
  if (!net.isConnected) return 'offline';
  return net.type === Network.NetworkStateType.WIFI || net.type === Network.NetworkStateType.ETHERNET
    ? 'unmetered'
    : 'metered';
}

export async function currentConnection(): Promise<Connection> {
  return connectionOf(await Network.getNetworkStateAsync());
}

/** Why the download cannot run on this connection right now, or null when it can. */
function blockedBy(connection: Connection): WaitReason | null {
  if (connection === 'offline') return 'offline';
  if (connection === 'metered' && !allowCellular) return 'wifi';
  return null;
}

/** Notices a download left unfinished, for example when the app was closed, so it can be resumed. */
export async function checkUnfinishedDownload(): Promise<void> {
  if (state.phase !== 'idle' && state.phase !== 'failed' && state.phase !== 'done') return;
  const written = await partSize().catch(() => 0);
  if (written > 0) setState({ phase: 'idle', written });
}

/**
 * Starts the download, or resumes an unfinished one. Unless mobile data is
 * allowed, it waits for Wi-Fi, pauses when the phone leaves Wi-Fi and carries
 * on by itself when it is back, while the app is open.
 */
export async function startModelDownload(options: { allowCellular: boolean }): Promise<void> {
  if (state.phase === 'downloading' || state.phase === 'installing') return;
  allowCellular = options.allowCellular;
  watchNetwork();
  const reason = blockedBy(await currentConnection());
  if (reason) {
    attempt += 1;
    setState({ phase: 'waiting', written: await partSize(), reason });
    return;
  }
  await run();
}

/** Stops the download and deletes what was downloaded so far. */
export async function cancelModelDownload(): Promise<void> {
  attempt += 1;
  const current = task;
  task = null;
  stopWatching();
  if (current) await current.cancelAsync().catch(() => undefined);
  await FileSystem.deleteAsync(PART_PATH, { idempotent: true });
  setState({ phase: 'idle', written: 0 });
}

function watchNetwork() {
  if (networkWatch) return;
  networkWatch = Network.addNetworkStateListener((net) => {
    const reason = blockedBy(connectionOf(net));
    if (state.phase === 'downloading' && reason) {
      pause(reason);
    } else if (state.phase === 'waiting' && !reason) {
      run();
    } else if (state.phase === 'waiting' && reason && reason !== state.reason) {
      setState({ ...state, reason });
    }
  });
}

function stopWatching() {
  networkWatch?.remove();
  networkWatch = null;
}

async function pause(reason: WaitReason) {
  attempt += 1;
  const current = task;
  task = null;
  setState({ phase: 'waiting', written: state.written, reason });
  // Pausing ends the request; what was written stays in the part file and the next run resumes from it.
  if (current) {
    pausing = current.pauseAsync().catch(() => undefined);
    await pausing;
    pausing = null;
  }
  const written = await partSize().catch(() => state.written);
  if (state.phase === 'waiting') setState({ ...state, written });
}

function onProgress(id: number, written: number) {
  if (id !== attempt) return;
  const now = Date.now();
  if (now - lastProgressAt < 300 && written < RECOMMENDED_MODEL.bytes) return;
  lastProgressAt = now;
  setState({ phase: 'downloading', written });
}

async function run(): Promise<void> {
  const id = ++attempt;
  // Set straight away, so a network change meanwhile does not start a second run.
  setState({ phase: 'downloading', written: state.written });
  try {
    if (pausing) await pausing;
    await FileSystem.makeDirectoryAsync(MODEL_DIR, { intermediates: true });
    let written = await partSize();
    if (written > RECOMMENDED_MODEL.bytes) {
      await FileSystem.deleteAsync(PART_PATH, { idempotent: true });
      written = 0;
    }
    const needed = RECOMMENDED_MODEL.bytes - written + SPARE_BYTES;
    const free = await FileSystem.getFreeDiskStorageAsync();
    if (free < needed) {
      throw new Error(
        `The phone needs about ${Math.ceil(needed / (1024 * 1024))} MB free for the model. Free some space and try again.`,
      );
    }
    if (id !== attempt) return;
    setState({ phase: 'downloading', written });

    if (written < RECOMMENDED_MODEL.bytes) {
      // Resuming sends the size already written as the starting byte (an HTTP range request).
      task = FileSystem.createDownloadResumable(
        RECOMMENDED_MODEL.url,
        PART_PATH,
        {},
        (progress) => onProgress(id, progress.totalBytesWritten),
        written > 0 ? String(written) : undefined,
      );
      const result = await task.downloadAsync();
      if (id !== attempt) return; // paused or cancelled meanwhile
      task = null;
      if (!result) return;
      if (result.status !== 200 && result.status !== 206) {
        await FileSystem.deleteAsync(PART_PATH, { idempotent: true });
        throw new Error(`The download server answered with error ${result.status}. Try again later.`);
      }
    }

    setState({ phase: 'installing', written: RECOMMENDED_MODEL.bytes });
    await verifyAndInstall();
    if (id !== attempt) return;
    stopWatching();
    setState({ phase: 'done', written: 0 });
  } catch (error) {
    if (id !== attempt) return;
    task = null;
    const written = await partSize().catch(() => 0);
    // A dropped connection is not a failure: wait for it to come back and carry on.
    const reason = blockedBy(await currentConnection().catch(() => 'offline' as const));
    if (reason) {
      setState({ phase: 'waiting', written, reason });
      return;
    }
    stopWatching();
    setState({ phase: 'failed', written, message: error instanceof Error ? error.message : String(error) });
  }
}

async function verifyAndInstall(): Promise<void> {
  const size = await partSize();
  const head =
    size === RECOMMENDED_MODEL.bytes
      ? await FileSystem.readAsStringAsync(PART_PATH, {
          encoding: FileSystem.EncodingType.Base64,
          position: 0,
          length: 4,
        })
      : '';
  if (head !== GGUF_MAGIC_BASE64) {
    await FileSystem.deleteAsync(PART_PATH, { idempotent: true });
    throw new Error('The downloaded file was incomplete or damaged, so it was deleted. Try again.');
  }
  await installModel(PART_PATH);
}
