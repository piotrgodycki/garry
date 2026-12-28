import { useCallback, useEffect, useRef, useState, type ComponentRef } from "react";
import { Alert, Linking, ScrollView, StyleSheet, Text, View } from "react-native";
import { Stack, useLocalSearchParams } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import type { PushPreview, Thread, ThreadDiff, ThreadEvent } from "garry-client";
import { useConnection } from "../../lib/connection";
import { mono, usePalette } from "../../lib/theme";
import { Body, Button, Card, Field, IconButton, Label, Loading } from "../../lib/ui";
import { confirmWithBiometrics } from "../../lib/biometrics";

export default function ThreadScreen() {
  const { id } = useLocalSearchParams<{ id: string }>();
  const { client } = useConnection();
  const p = usePalette();
  const inset = useSafeAreaInsets();
  const [thread, setThread] = useState<Thread | null>(null);
  const [events, setEvents] = useState<ThreadEvent[]>([]);
  const [diff, setDiff] = useState<ThreadDiff | null>(null);
  const [message, setMessage] = useState("");
  // the project is only on the computer: work is accepted into it, there is no pull request yet
  const [local, setLocal] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const scroll = useRef<ComponentRef<typeof ScrollView>>(null);

  const refresh = useCallback(async () => {
    if (!client || !id) return;
    const [{ thread, local }, d] = await Promise.all([client.thread(id), client.threadDiff(id).catch(() => null)]);
    setThread(thread);
    setDiff(d);
    setLocal(local === true);
  }, [client, id]);

  useEffect(() => {
    if (!client || !id) return;
    const ctl = new AbortController();
    setEvents([]);
    void refresh();
    client
      .threadEvents(
        id,
        (e) => {
          setEvents((l) => [...l, e]);
          if (e.type === "status" || e.type === "git") void refresh();
        },
        ctl.signal,
      )
      .catch(() => undefined);
    return () => ctl.abort();
  }, [client, id, refresh]);

  /** Waits for a yes unless the project allows pushing, then asks for Face ID. */
  const openPr = async () => {
    if (!client) return;
    const c = client;
    let preview: PushPreview;
    try {
      preview = await c.pushPreview(id);
    } catch (e) {
      return setError(String((e as Error).message ?? e));
    }
    if (preview.refused) return Alert.alert("Not pushed", preview.refused);
    const go = () => void act(() => c.openPullRequest(id, undefined, undefined, true), `Push ${preview.branch}`);
    if (preview.mode === "allow") return go();
    const commits = preview.commits.map((c) => `• ${c.subject}`).join("\n");
    Alert.alert(
      "Push and open a pull request?",
      `${preview.branch}\nto ${preview.remote ?? "?"}, into ${preview.base}${preview.draft ? " (draft)" : ""}\n\n${commits}`,
      [
        { text: "Cancel", style: "cancel" },
        { text: "Push", onPress: go },
      ],
    );
  };

  const act = async (fn: () => Promise<unknown>, confirm?: string) => {
    if (confirm && !(await confirmWithBiometrics(confirm))) return;
    setError(null);
    try {
      await fn();
      await refresh();
    } catch (e) {
      setError(String((e as Error).message ?? e));
    }
  };

  if (!thread || !client) return <Loading />;
  const running = thread.status === "running";
  // a commit over red checks is a person's explicit choice
  const red = events.findLast((e) => e.type === "gate")?.ok === false;
  return (
    <View style={{ flex: 1 }}>
      <Stack.Screen options={{ title: thread.title }} />
      <ScrollView ref={scroll} contentContainerStyle={s.page} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}>
        {events.map((e, i) => {
          if (e.type === "user" && e.auto) return <Label key={i}>Sent back to the agent to fix</Label>;
          if (e.type === "user")
            return (
              <View key={i} style={[s.user, { backgroundColor: p.primary }]}>
                <Body style={{ color: p.onPrimary }}>{e.text}</Body>
              </View>
            );
          if (e.type === "text") return <Body key={i}>{e.text}</Body>;
          if (e.type === "tool")
            return (
              <Text key={i} style={[mono, s.tool, { color: p.muted }]}>
                <Text style={{ color: p.text, fontWeight: "700" }}>{e.name}</Text> {e.summary}
              </Text>
            );
          if (e.type === "tool_result" && !e.ok)
            return (
              <Text key={i} style={[mono, s.tool, { color: p.fail }]}>
                {e.preview}
              </Text>
            );
          if (e.type === "auto") return <Label key={i}>{e.reason}</Label>;
          if (e.type === "approval")
            return (
              <Label key={i}>
                {e.approved ? "You approved" : "You declined"}: {e.request}
              </Label>
            );
          if (e.type === "gate")
            return e.ok ? (
              <Label key={i}>Checks passed</Label>
            ) : (
              <Text key={i} style={[mono, s.tool, { color: p.fail }]}>
                <Text style={{ fontWeight: "700" }}>Checks failed</Text>
                {"\n"}
                {e.output}
              </Text>
            );
          if (e.type === "turn_end") return <Label key={i}>{e.ok ? "Turn done" : "Turn stopped"}</Label>;
          if (e.type === "git")
            return (
              <Label key={i}>
                {e.action === "commit"
                  ? `Committed ${e.detail.slice(0, 7)}`
                  : e.action === "repo"
                    ? "Repository created on GitHub"
                    : e.action === "accept"
                      ? `Accepted into ${e.detail}`
                      : "Pull request opened"}
              </Label>
            );
          if (e.type === "error")
            return (
              <Body key={i} style={{ color: p.fail }}>
                {e.message}
              </Body>
            );
          return null;
        })}
        {running && <Label live>Working</Label>}

        <Card>
          <Label>
            Changes · {diff?.files.length ?? 0} {diff?.files.length === 1 ? "file" : "files"}
          </Label>
          {diff?.files.map((f) => (
            <Text key={f.path} style={[mono, { color: p.text, fontSize: 13 }]}>
              {f.path}{" "}
              <Text style={{ color: p.muted }}>
                +{f.additions} −{f.deletions}
              </Text>
            </Text>
          ))}
          {thread.pr ? (
            <Button onPress={() => void Linking.openURL(thread.pr!.url)}>Open pull request #{thread.pr.number}</Button>
          ) : (
            <View style={{ gap: 8 }}>
              <Button
                disabled={running || !diff?.uncommitted}
                onPress={() => void act(() => client.commitThread(id, "", red), red ? "Commit although the checks are red" : "Commit these changes")}
              >
                {red ? "Commit anyway (checks are red)" : "Commit"}
              </Button>
              {local ? (
                <Button
                  kind="ghost"
                  disabled={running || !thread.commit || Boolean(thread.accepted) || Boolean(diff?.uncommitted)}
                  onPress={() => void act(() => client.acceptThread(id, red), red ? "Accept although the checks are red" : "Accept this work into the project")}
                >
                  {thread.accepted ? "Accepted into the project" : red ? "Accept anyway (checks are red)" : "Accept into the project"}
                </Button>
              ) : (
                <Button kind="ghost" disabled={running || !thread.commit || Boolean(diff?.uncommitted)} onPress={() => void openPr()}>
                  Open pull request
                </Button>
              )}
            </View>
          )}
        </Card>
        {error ? <Body style={{ color: p.fail }}>{error}</Body> : null}
      </ScrollView>

      <View style={[s.composer, { borderTopColor: p.line, backgroundColor: p.surface, paddingBottom: Math.max(inset.bottom, 12) }]}>
        <Field
          value={message}
          onChangeText={setMessage}
          editable={!running}
          placeholder={running ? "The agent is working…" : "Ask for a change…"}
          multiline
          style={s.input}
        />
        {running ? (
          <IconButton kind="danger" icon="stop" label="Stop" onPress={() => void act(() => client.stopThread(id))} />
        ) : (
          <IconButton
            icon="send"
            label="Send"
            disabled={!message.trim()}
            onPress={() => void act(async () => (await client.sendMessage(id, message), setMessage("")))}
          />
        )}
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  page: { padding: 16, gap: 10, width: "100%", maxWidth: 720, alignSelf: "center" },
  user: { alignSelf: "flex-end", maxWidth: "86%", borderRadius: 16, borderBottomRightRadius: 5, paddingHorizontal: 14, paddingVertical: 10 },
  tool: { fontSize: 12.5 },
  composer: { borderTopWidth: 1, padding: 12, gap: 8, flexDirection: "row", alignItems: "flex-end" },
  input: { flex: 1, minWidth: 0, maxHeight: 120 },
});
