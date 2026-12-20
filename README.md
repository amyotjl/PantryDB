# Pantry

An Android app that photographs grocery receipts, extracts the items on the phone, and keeps a
pantry and a to-buy list. Photos, receipts and lists stay on the phone. The only network use is
looking up barcode numbers in Open Food Facts, which can be turned off in Settings, the optional
one-time download of the language model, and reading the caption of an Instagram post you share
with the app.

## What it does

- **Scan a receipt** with the camera (or pick a photo, or type one in by hand).
- **Review and edit** every extracted line before saving: name, quantity, storage place, delete, add.
  The photo stays pinned above the list (pinch to zoom, drag to move). Lines to check come first and
  are open. The other lines are one compact row each until tapped, and not-food lines are dimmed at
  the end. After saving, a message says what changed, with Undo.
- **Pantry**: items grouped by fridge, freezer and cupboard, each with a Full / Low / Out level you
  tap to change. Swipe a row right to add it to the to-buy list, left to delete it (both can be
  undone). Add, edit and delete items by hand.
- **To buy**: your own list, with one-tap suggestions for pantry items that are low or out. Ticked
  items go back into the pantry as full. A large-type shopping mode is one tap away.
- **Receipts**: every saved receipt stays editable and deletable.
- **Recipes**: in Instagram, tap Share on a recipe post, then Pantry. The app reads the post's
  caption, finds the ingredients and steps, and saves the recipe. Each ingredient shows whether it is
  in the pantry (Have, Low, Out), already on the list, or still to buy; the ones that are out or
  missing are ticked, and one tap adds them to the to-buy list (with Undo).

## How recipes are read

1. **The shared link** (`src/recipe/useSharedText.ts`, `src/recipe/share.ts`): Instagram shares only
   the post's link. Tracking parameters (`igsh`) are dropped.
2. **The caption** (`src/recipe/fetchCaption.ts`): one plain request for the post's public page,
   which carries the caption in its `og:description`. Instagram often answers with its login page
   instead; the app then asks for the caption to be pasted, with a button that opens the post.
   "Paste a recipe instead" on the Recipes tab does the same without a link.
3. **Ingredients and steps** (`src/recipe/recipePrompt.ts`): the language model copies the
   ingredient lines and steps, and code checks that every line is in the caption and reads the
   quantities (`src/recipe/ingredient.ts`). Without the model, lines that start with a quantity are
   ingredients and numbered lines are steps, all marked to check.
4. **Pantry match** (`src/recipe/pantryMatch.ts`): an ingredient is a pantry item when one name's
   words are all in the other ("lean beef strips" is "beef", "rice" is "basmati rice").

## How extraction works

1. **OCR**: Google ML Kit text recognition, on the phone (`src/extract/ocr.ts`). Text fragments
   at the same height are joined back into receipt rows (`src/extract/rows.ts`).
2. **Layout rules** (`src/extract/heuristics.ts`): keep product rows, read item numbers, quantity
   prefixes like `(2)`, weight and `2 @ $6.00` lines, drop totals, taxes, deposits, payments
   and tax flags (`RJ`, `FPRJ`), and read the store, date and language.
3. **Knowledge bank** (`src/extract/knowledge.ts`): every saved receipt teaches the app what its
   lines are. A barcode is recognised in any store; a store's own item number or printed text is
   recognised in the same store, including close matches for small OCR slips.
4. **Barcode database** (`src/extract/products.ts`): Loblaw-family stores (Maxi, Provigo,
   Loblaws) print the UPC barcode without its check digit (`src/extract/codes.ts`). Unknown
   barcodes are looked up in Open Food Facts, two at a time with retries, and every answer is
   cached on the phone.
5. **Language model** (optional, `src/extract/llm.ts`): a small GGUF model run by llama.rn names
   only the lines still unknown, in the receipt's language, without brands. It gets the
   barcode-database answer as a hint and your own confirmed lines from the same store as examples,
   and may answer "?" instead of guessing. It starts loading when the scan menu opens.

Each line on the review screen says where its name came from (Remembered, Barcode database,
Language model, As printed). Lines that were guessed are marked Check.

## Stack

- Expo SDK 58 / React Native 0.88 (new architecture), TypeScript 6
- WatermelonDB 0.28 on SQLite (`src/db`)
- `@react-native-ml-kit/text-recognition` for OCR
- `llama.rn` for the on-device language model

## Build and install on a phone

Needs Node 22.13 or newer (24 is fine; odd-numbered releases are not supported; `.node-version`
asks for 24, which fnm switches to on its own), a JDK from 17 to
25, and the Android SDK (Android Studio installs it). Builds are tested with JDK 25. Gradle
downloads the Android platform, NDK and CMake it needs on the first build.

```powershell
npm install
$env:ANDROID_HOME = "$env:LOCALAPPDATA\Android\Sdk"
npx expo prebuild --platform android
cd android
.\gradlew.bat assembleRelease -PreactNativeArchitectures=arm64-v8a
```

The APK is written to `android\app\build\outputs\apk\release\app-release.apk`.

On the phone: Settings > About phone > tap "Build number" seven times, then Settings > System >
Developer options > turn on "USB debugging". Connect the USB cable, accept the prompt, then:

```powershell
& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" install -r android\app\build\outputs\apk\release\app-release.apk
```

### Install without a cable

With the phone on the same Wi-Fi as the PC:

```powershell
npm run serve-apk
```

Scan the QR code it prints (or open the address in Chrome on the phone) and tap "Download and
install". The first time, Android asks to allow Chrome to install apps. Only the APK and that page
are served, on the home network; Ctrl+C stops it. If Windows asks, allow Node.js on Private networks.

After changing `app.config.js` or adding a package with native code, run
`npx expo prebuild --platform android` before building: the build script only runs it when the
`android` folder does not exist yet. Prebuild recreates `android`; its `debug.keystore` is the same
file every time (Expo's template debug key), so updates still install over the app.

An update installs over the app and keeps its data because every build is signed with the same key
(`android/app/debug.keystore`). A build signed with another key (for example from EAS) cannot
update it: the old app would have to be uninstalled first, which deletes its data.

## Add the language model

In the app: Pantry > gear icon > "Download model". It downloads Qwen2.5 1.5B Instruct (Q4_K_M,
1,066 MB) from Hugging Face, pinned to one repository revision, over Wi-Fi only unless you choose
mobile data. If the phone leaves Wi-Fi the download pauses and carries on when it is back. If the app
is closed, "Resume" picks up from what was already written. The file is checked (exact size and
GGUF header) before it is installed (`src/extract/modelDownload.ts`).

Or download a GGUF model on the PC and import it. A good fit for a Pixel 7 (about 1.1 GB):

```powershell
curl.exe -L -o qwen2.5-1.5b-instruct-q4_k_m.gguf "https://huggingface.co/Qwen/Qwen2.5-1.5B-Instruct-GGUF/resolve/main/qwen2.5-1.5b-instruct-q4_k_m.gguf"
& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" push qwen2.5-1.5b-instruct-q4_k_m.gguf /sdcard/Download/
```

Then in the app: Pantry > gear icon > "Import a .gguf file instead" and pick the file from Downloads. The app
copies it into its private storage; the copy in Downloads can be deleted afterwards.

## Test data

Settings > Export test data writes every saved receipt (OCR fragments with positions, the text
that was read, and the lines as confirmed) to a JSON file in a folder you choose. Photos are not
included. Two real receipts are transcribed as unit-test fixtures in `__tests__/maxi.test.ts`
and `__tests__/fixtures/`, with card digits and reference numbers replaced by zeros. Their photos
stay out of the repository: put receipt photos in `testPhotos/`, which git ignores.

## Develop

```powershell
npm run typecheck   # TypeScript
npm test            # receipt parsing tests
npx expo lint       # lint
```

For a debug build with live reload, run `npx expo run:android` with the phone connected.

If Gradle downloads fail with `bad_record_mac`, use `scripts\build-android.ps1`: it forces TLS 1.2
and retries.

## Known limits

- Editing a saved receipt adds new products to the pantry but does not remove or re-level existing
  ones, so stock levels you set by hand are kept.
- Receipts photographed at an angle or crumpled can have names and prices matched to the wrong row.
- Open Food Facts has no entry for some products and its names are sometimes off (it lists PC
  fusilli as "rotini"). Correct the name once on the review screen and the knowledge bank keeps it.
- Store-specific item numbers (not barcodes) cannot be looked up; the Look up button opens a web
  search instead.
- iOS is not set up.
