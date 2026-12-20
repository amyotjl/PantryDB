import { MaterialIcons } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, KeyboardAvoidingView, Linking, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { Btn, Header } from '../components/ui';
import { Recipe } from '../db/models';
import { saveRecipe } from '../db/recipes';
import { extractRecipe, warmUpModel } from '../extract/llm';
import { cleanCaption, looksLikeRecipe } from '../recipe/caption';
import { fetchInstagramCaption } from '../recipe/fetchCaption';
import { findInstagramPost } from '../recipe/share';
import { C, F } from '../theme';

type Stage =
  | { kind: 'fetching' }
  | { kind: 'paste'; why: 'blocked' | 'offline' | 'none' | 'empty' | 'elsewhere' }
  | { kind: 'reading'; tokens: number };

const WHY: Record<Exclude<Stage, { kind: 'fetching' | 'reading' }>['why'], string> = {
  blocked: 'Instagram did not show the caption without logging in. Open the post, copy its caption, and paste it here.',
  offline: 'Instagram could not be reached. Check the connection, or paste the caption here.',
  none: 'Paste the text of a recipe: a caption, or a list of ingredients and steps.',
  empty: 'No ingredients or steps were found in that text. Paste the part with the ingredient list.',
  elsewhere: 'This post says the recipe is somewhere else (the link in the bio, or by message). Paste it here once you have it.',
};

/**
 * Turns a shared post (or pasted text) into a saved recipe: reads the caption
 * from Instagram, asks for it when Instagram will not show it, then reads the
 * ingredients and steps.
 */
export function RecipeImportScreen(props: {
  sharedText: string | null;
  onClose: () => void;
  onSaved: (recipe: Recipe) => void;
}) {
  const post = props.sharedText ? findInstagramPost(props.sharedText) : null;
  const [postUrl, setPostUrl] = useState(post?.url ?? '');
  const [stage, setStage] = useState<Stage>(post ? { kind: 'fetching' } : { kind: 'paste', why: 'none' });
  const [pasted, setPasted] = useState(post ? '' : (props.sharedText ?? ''));
  const alive = useRef(true);

  useEffect(() => {
    alive.current = true;
    // Load the model while the caption is fetched or pasted.
    warmUpModel();
    return () => {
      alive.current = false;
    };
  }, []);

  const read = async (caption: string, url: string) => {
    setStage({ kind: 'reading', tokens: 0 });
    try {
      const { draft, usedModel } = await extractRecipe(caption, (tokens) => {
        if (alive.current) setStage({ kind: 'reading', tokens });
      });
      if (!alive.current) return;
      if (draft.empty) {
        setPasted(caption);
        setStage({ kind: 'paste', why: draft.elsewhere ? 'elsewhere' : 'empty' });
        return;
      }
      const recipe = await saveRecipe(draft, { url, caption: cleanCaption(caption), readBy: usedModel ? 'model' : 'rules' });
      if (alive.current) props.onSaved(recipe);
    } catch (error) {
      if (!alive.current) return;
      Alert.alert('Could not read the recipe', error instanceof Error ? error.message : String(error));
      setPasted(caption);
      setStage({ kind: 'paste', why: 'empty' });
    }
  };

  // Once, for the post that was shared.
  useEffect(() => {
    if (!post) return;
    (async () => {
      // Some apps share the caption along with the link.
      if (post.extraText && looksLikeRecipe(cleanCaption(post.extraText))) {
        await read(post.extraText, post.url);
        return;
      }
      const result = await fetchInstagramCaption(post.url);
      if (!alive.current) return;
      setPostUrl(result.url);
      if (result.ok) await read(result.caption, result.url);
      else setStage({ kind: 'paste', why: result.reason });
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <KeyboardAvoidingView style={{ flex: 1 }} behavior="padding">
      <Header title={postUrl ? 'Recipe from Instagram' : 'Paste a recipe'} onBack={props.onClose} />

      {stage.kind === 'paste' ? (
        <ScrollView contentContainerStyle={s.body} keyboardShouldPersistTaps="handled">
          <View style={s.note}>
            <MaterialIcons name={stage.why === 'none' ? 'content-paste' : 'info-outline'} size={22} color={C.lowText} />
            <Text style={s.noteText}>{WHY[stage.why]}</Text>
          </View>
          {postUrl ? (
            <Btn variant="ghost" icon="open-in-new" label="Open the post" onPress={() => Linking.openURL(postUrl)} />
          ) : null}
          <TextInput
            accessibilityLabel="Recipe text"
            placeholder={'Ingredients:\n2 cups flour\n1 tsp salt\n…'}
            placeholderTextColor={C.muted}
            multiline
            value={pasted}
            onChangeText={setPasted}
            textAlignVertical="top"
            style={s.input}
          />
          <Btn label="Read the recipe" icon="auto-awesome" disabled={!pasted.trim()} onPress={() => read(pasted, postUrl)} />
        </ScrollView>
      ) : (
        <View style={s.busy}>
          <ActivityIndicator size="large" color={C.pine} />
          <Text style={s.busyTitle}>{stage.kind === 'fetching' ? 'Getting the caption' : 'Reading the recipe'}</Text>
          <Text style={s.busyBody}>
            {stage.kind === 'fetching'
              ? 'Asking Instagram for this post'
              : stage.tokens
                ? `Finding ingredients and steps (${stage.tokens})`
                : 'Finding ingredients and steps'}
          </Text>
        </View>
      )}
    </KeyboardAvoidingView>
  );
}

const s = StyleSheet.create({
  body: { gap: 12, paddingHorizontal: 16, paddingBottom: 24 },
  note: { flexDirection: 'row', gap: 10, padding: 14, borderRadius: 12, backgroundColor: C.lowBg },
  noteText: { flex: 1, fontFamily: F.regular, fontSize: 14, lineHeight: 20, color: C.lowText },
  input: {
    minHeight: 220,
    borderWidth: 1,
    borderColor: C.border,
    borderRadius: 12,
    padding: 12,
    fontFamily: F.regular,
    fontSize: 15,
    lineHeight: 21,
    color: C.pine,
    backgroundColor: C.card,
  },
  busy: { flex: 1, alignItems: 'center', justifyContent: 'center', gap: 10, padding: 32 },
  busyTitle: { fontFamily: F.bold, fontSize: 17, color: C.pine },
  busyBody: { fontFamily: F.regular, fontSize: 14, color: C.muted, textAlign: 'center' },
});
