import { useCallback, useEffect, useState } from "react";
import { Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from "react-native";
import { Redirect, useFocusEffect, useRouter } from "expo-router";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { GarryError, type Feature, type LiveAsk, type LiveLane, type LiveView } from "garry-client";
import { confirmWithBiometrics } from "../lib/biometrics";
import { useConnection } from "../lib/connection";
import { GarryLogo } from "../lib/GarryMark";
import { Icon, type IconName } from "../lib/icons";
import { STAGES, tint, usePalette, type State } from "../lib/theme";
import { Body, Button, Card, CrewFace, Field, Group, IconButton, Loading, Notice, Pill, Section, Stages } from "../lib/ui";

const WORD: Record<string, string> = { work: "Working", wait: "Needs you", fail: "Failed", done: "Ready" };
const ago = (iso: string) => {
  const m = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  return m < 1 ? "just now" : m < 60 ? `${m} min` : `${Math.floor(m / 60)} h`;
};

export default function Home() {
  const { ready, client, connection } = useConnection();
  const router = useRouter();
  const p = usePalette();
  const inset = useSafeAreaInsets();
  const [features, setFeatures] = useState<Feature[] | null>(null);
  const [live, setLive] = useState<LiveView | null>(null);
  const [error, setError] = useState<GarryError | Error | null>(null);
  const [refreshing, setRefreshing] = useState(false);

  const load = useCallback(async () => {
    if (!client) return;
    try {
      const [f, l] = await Promise.all([client.features(), client.live(24).catch(() => null)]);
      setFeatures(f);
      setLive(l);
      setError(null);
    } catch (e) {
      setError(e as Error);
    }
  }, [client]);

  useFocusEffect(
    useCallback(() => {
      void load();
    }, [load]),
  );
  useEffect(() => {
    const t = setInterval(() => void load(), 5000);
    return () => clearInterval(t);
  }, [load]);

  if (!ready) return <Loading />;
  if (!connection) return <Redirect href="/connect" />;

  const unpaired = error instanceof GarryError && error.unpaired;
  const lanes = (live?.lanes ?? []).filter((l) => l.state === "work" || l.state === "done");
  const working = lanes.filter((l) => l.state === "work").length;
  const sides = { paddingLeft: 16 + inset.left, paddingRight: 16 + inset.right };
  return (
    <View style={{ flex: 1, backgroundColor: p.bg }}>
      <View style={[s.header, sides, { paddingTop: inset.top + 8 }]}>
        <GarryLogo size={40} busy={working > 0 && !live?.halted} />
        <IconButton kind="ghost" icon="settings" label="Settings" onPress={() => router.push("/settings")} />
      </View>
      <ScrollView
        style={{ flex: 1 }}
        contentContainerStyle={[s.page, sides]}
        keyboardShouldPersistTaps="handled"
        automaticallyAdjustKeyboardInsets
        refreshControl={
          <RefreshControl
            refreshing={refreshing}
            tintColor={p.muted}
            onRefresh={async () => {
              setRefreshing(true);
              await load();
              setRefreshing(false);
            }}
          />
        }
      >
        {live && (
          <View style={s.counts}>
            <Count icon="inbox" state="wait" n={live.needsYou.length} word={live.needsYou.length === 1 ? "needs you" : "need you"} />
            <Count icon="working" state="work" n={working} word="working" />
            <Count icon="check" state="done" n={lanes.length - working} word="ready" />
          </View>
        )}
        {live?.halted && (
          <Notice action={<Button onPress={() => void client?.resumeAgents().then(load)}>Resume</Button>}>
            All agents are stopped. Nothing starts until you resume.
          </Notice>
        )}

        {live && (
          <>
            <Section title="Needs you" />
            {live.needsYou.length === 0 ? (
              <Body muted>Nothing needs you. When an agent asks something or stops, it shows up here.</Body>
            ) : (
              live.needsYou.map((a) => <Ask key={`${a.threadId}:${a.at}`} ask={a} onDone={load} />)
            )}
            {lanes.length > 0 && (
              <>
                <Section title="Agents">
                  {working > 0 && !live.halted && (
                    <Button
                      small
                      kind="danger"
                      icon="stop"
                      label="Stop all agents"
                      onPress={() => void confirmWithBiometrics("Stop all agents").then((yes) => (yes ? client?.stopAgents().then(load) : undefined))}
                    >
                      Stop all
                    </Button>
                  )}
                </Section>
                <Group>
                  {lanes.map((l) => (
                    <Agent key={l.threadId} lane={l} />
                  ))}
                </Group>
              </>
            )}
          </>
        )}

        <Section title="Features" />
        {error ? (
          <Notice action={<Button onPress={() => (unpaired ? router.push("/connect") : void load())}>{unpaired ? "Pair again" : "Try again"}</Button>}>
            {unpaired
              ? "This phone is no longer paired with Garry. Run garry pair on your computer and scan the new code."
              : `Garry cannot be reached at ${connection.baseUrl}. Is garry serve running with --host, and are you on the same network?`}
          </Notice>
        ) : !features ? (
          <Loading />
        ) : features.length === 0 ? (
          <Notice>No features yet. Tap New feature to plant the first one.</Notice>
        ) : (
          <Group>
            {features.map((f) => (
              <FeatureRow key={f.id} feature={f} />
            ))}
          </Group>
        )}
      </ScrollView>

      <View style={[s.dock, sides, { paddingBottom: Math.max(inset.bottom, 12), backgroundColor: p.surface, borderTopColor: p.line }]}>
        <View style={{ flex: 1 }}>
          <Button icon="plus" onPress={() => router.push("/new")}>
            New work
          </Button>
        </View>
        <View style={{ flex: 1 }}>
          <Button kind="ghost" onPress={() => router.push("/feature/new")}>
            New feature
          </Button>
        </View>
      </View>
    </View>
  );
}

/** One of the counts at the top, as in the dashboard's top bar; a zero goes quiet. */
function Count({ icon, state, n, word }: { icon: IconName; state: State; n: number; word: string }) {
  const p = usePalette();
  const color = n > 0 ? p[state] : p.muted;
  return (
    <View accessible accessibilityLabel={`${n} ${word}`} style={s.count}>
      <Icon name={icon} size={18} color={color} />
      <Text style={[s.countText, { color: p.muted }]}>
        <Text style={{ color, fontWeight: "700" }}>{n}</Text> {word}
      </Text>
    </View>
  );
}

function FeatureRow({ feature: f }: { feature: Feature }) {
  const router = useRouter();
  const p = usePalette();
  const stage = STAGES.indexOf(f.status as (typeof STAGES)[number]);
  const shipped = stage < 0;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${f.id} ${f.title}, ${shipped ? "shipped" : `${f.status}, stage ${stage + 1} of ${STAGES.length}`}`}
      onPress={() => router.push({ pathname: "/feature/[id]", params: { id: f.id } })}
      style={({ pressed }) => [s.feature, pressed && { backgroundColor: p.surface3 }]}
    >
      <View style={s.between}>
        <Body muted style={s.small}>
          {f.id}
        </Body>
        <Body style={{ ...s.small, fontWeight: "600", color: shipped ? p.done : p.work }}>
          {shipped ? "Shipped" : `${f.status[0].toUpperCase()}${f.status.slice(1)}, ${stage + 1} of ${STAGES.length}`}
        </Body>
      </View>
      <Body style={s.strong}>{f.title}</Body>
      <Stages current={shipped ? STAGES.length : stage} />
      {f.services.length > 0 && (
        <Body muted style={s.small}>
          {f.services.join(", ")}
        </Body>
      )}
    </Pressable>
  );
}

function Ask({ ask, onDone }: { ask: LiveAsk; onDone: () => Promise<void> }) {
  const { client } = useConnection();
  const router = useRouter();
  const p = usePalette();
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const question = ask.kind === "question";
  const state: State = ask.kind === "stopped" ? "fail" : "wait";
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setError(null);
    try {
      await fn();
      setText("");
      await onDone();
    } catch (e) {
      setError(String((e as Error).message ?? e));
    } finally {
      setBusy(false);
    }
  };
  const send = async (message: string) => {
    if (client && message.trim()) await act(() => client.sendMessage(ask.threadId, message.trim()));
  };
  const decide = async (approve: boolean) => {
    if (!client) return;
    if (approve && !(await confirmWithBiometrics(`Approve: ${ask.text}`))) return;
    await act(() => client.decideApproval(ask.threadId, approve, text.trim() || undefined));
  };
  return (
    <Card tone={state}>
      <Pressable
        accessibilityRole="link"
        accessibilityLabel={`Open the work: ${ask.title}`}
        onPress={() => router.push({ pathname: "/thread/[id]", params: { id: ask.threadId } })}
        style={({ pressed }) => [s.who, pressed && { opacity: 0.6 }]}
      >
        <CrewFace state={state} size={40} />
        <View style={{ flex: 1 }}>
          <Body style={s.strong}>{ask.title}</Body>
          <View style={s.meta}>
            <Body style={{ ...s.small, fontWeight: "600", color: p[state] }}>
              {ask.kind === "approval" ? "Wants your yes" : question ? "Asks a question" : "Stopped before finishing"}
            </Body>
            <Body muted style={s.small}>
              {ago(ask.at)}
            </Body>
          </View>
        </View>
        <Icon name="next" size={18} color={p.muted} />
      </Pressable>
      <View style={[s.msg, { backgroundColor: tint(p[state], p.surface, 0.07) }]}>
        <Body>
          {ask.kind !== "stopped" || ask.text !== "Stopped before finishing"
            ? ask.text
            : "It did not say why. Let it fix what went wrong, or open the work to look."}
        </Body>
      </View>
      {ask.kind === "approval" ? (
        <>
          <Field
            value={text}
            onChangeText={setText}
            editable={!busy}
            placeholder="A note for the agent (optional)"
            accessibilityLabel={`note for ${ask.title}`}
          />
          <View style={s.actions}>
            <View style={{ flex: 1 }}>
              <Button disabled={busy} onPress={() => void decide(true)}>
                Approve
              </Button>
            </View>
            <View style={{ flex: 1 }}>
              <Button kind="ghost" disabled={busy} onPress={() => void decide(false)}>
                Decline
              </Button>
            </View>
          </View>
        </>
      ) : question ? (
        <View style={s.actions}>
          <Field
            value={text}
            onChangeText={setText}
            editable={!busy}
            placeholder="Your answer"
            accessibilityLabel={`answer ${ask.title}`}
            returnKeyType="send"
            onSubmitEditing={() => void send(text)}
            style={{ flex: 1, minWidth: 0 }}
          />
          <IconButton icon="send" label="Send" disabled={busy || !text.trim()} onPress={() => void send(text)} />
        </View>
      ) : (
        <Button disabled={busy} onPress={() => void send("That stopped before finishing. Look at what went wrong, fix it, and finish the task.")}>
          Let it fix
        </Button>
      )}
      {error ? <Body style={{ color: p.fail }}>{error}</Body> : null}
    </Card>
  );
}

function Agent({ lane }: { lane: LiveLane }) {
  const router = useRouter();
  const p = usePalette();
  const state = (lane.state ?? "idle") as State;
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${lane.title}, ${WORD[state] ?? "shipped"}`}
      onPress={() => router.push({ pathname: "/thread/[id]", params: { id: lane.threadId } })}
      style={({ pressed }) => [s.who, s.agent, pressed && { backgroundColor: p.surface3 }]}
    >
      <CrewFace state={state} size={40} />
      <View style={{ flex: 1 }}>
        <Body style={s.strong}>{lane.title}</Body>
        <Body muted style={s.small}>
          {lane.doing ?? lane.project}
        </Body>
      </View>
      <View>
        <Pill state={state}>{WORD[state] ?? "Shipped"}</Pill>
      </View>
    </Pressable>
  );
}

const s = StyleSheet.create({
  header: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", paddingBottom: 8 },
  page: { paddingTop: 4, paddingBottom: 24, gap: 12, width: "100%", maxWidth: 720, alignSelf: "center" },
  counts: { flexDirection: "row", flexWrap: "wrap", columnGap: 18, rowGap: 6 },
  count: { flexDirection: "row", alignItems: "center", gap: 6 },
  countText: { fontSize: 15, fontVariant: ["tabular-nums"] },
  between: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
  actions: { flexDirection: "row", gap: 8 },
  who: { flexDirection: "row", alignItems: "center", gap: 12 },
  meta: { flexDirection: "row", justifyContent: "space-between", gap: 8 },
  agent: { padding: 14 },
  feature: { padding: 14, gap: 8 },
  strong: { fontWeight: "600" },
  small: { fontSize: 13.5, lineHeight: 19 },
  msg: { borderRadius: 10, paddingHorizontal: 12, paddingVertical: 10 },
  dock: { flexDirection: "row", gap: 10, paddingTop: 12, borderTopWidth: 1 },
});
