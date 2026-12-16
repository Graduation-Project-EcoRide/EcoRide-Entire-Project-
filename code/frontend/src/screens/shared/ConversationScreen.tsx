import React, { useMemo, useRef, useState } from "react";
import { Pressable, ScrollView, StyleSheet, TextInput, View } from "react-native";
import { getBooking } from "../../api/bookings";
import { ApiError } from "../../api/client";
import { loadChat, sendMessage, type ChatMessage } from "../../api/chat";
import { errorMessage } from "../../api/errors";
import { Line, PersonLine, fareRangeText } from "../../bookings";
import { Card, Notice, Txt } from "../../components/primitives";
import { AppIcon } from "../../components/shared";
import { CHAT_MAX_LENGTH } from "../../constants";
import { useLocale } from "../../i18n/LocaleContext";
import { useServerData, useSocketEvent } from "../../realtime/useSocket";
import { useAppState } from "../../state/AppStateContext";
import { useNavigation } from "../../state/NavigationContext";
import { useAccent, useSession } from "../../state/SessionContext";
import { palette } from "../../theme";
import { validateChatMessage } from "../../validation";
import { answerFailure, RequestActions, RequestChip } from "../driver/RequestsScreen";

/**
 * One chat bubble. Memoized: a message never changes once it is shown, so adding a message does not re-render the ones already
 * there. The language reaches the text through the context, so a language switch still updates it.
 */
const ChatBubble = React.memo(function ChatBubble({ message, rtl }: { message: ChatMessage; rtl: boolean }) {
  const accent = useAccent();
  return (
    <View style={[styles.chatBubble, message.mine ? [styles.chatBubbleMine, { backgroundColor: accent.soft }] : styles.chatBubbleOther, rtl && { alignSelf: message.mine ? "flex-start" : "flex-end" }]}>
      <Txt size={14}>{message.body}</Txt>
    </View>
  );
});

/**
 * The list of messages. Memoized on the messages and the layout direction, so typing in the composer (which re-renders the screen
 * on every key) does not walk every bubble again.
 */
const ChatMessages = React.memo(function ChatMessages({ messages, rtl }: { messages: ChatMessage[]; rtl: boolean }) {
  const scroll = useRef<React.ComponentRef<typeof ScrollView>>(null);
  return (
    <ScrollView ref={scroll} contentContainerStyle={styles.chatHistory} showsVerticalScrollIndicator={false} onContentSizeChange={() => scroll.current?.scrollToEnd({ animated: false })}>
      {messages.map((message) => (
        <ChatBubble key={message.id} message={message} rtl={rtl} />
      ))}
    </ScrollView>
  );
});

const characters = (text: string) => [...text].length;

/**
 * The chat of one booking, pending or accepted (FR23, FR11, F54). A driver who opens a pending request sees the passenger and Accept / Reject on
 * top of the chat, so they can ask before answering. The chat has: the history (read page by page), new messages live (`chat:message`), and a
 * composer of 1 to 1000 characters counted the way the backend counts them. Once the passenger boards or the booking ends the chat
 * is closed: the history stays and the composer says so. After a lost connection or on return to the app it reads the chat again.
 */
export function ConversationScreen() {
  const { tr, rtl } = useLocale();
  const accent = useAccent();
  const { me, isDriver } = useSession();
  const { back } = useNavigation();
  const { chatBookingId, chatDrafts, setChatDrafts } = useAppState();
  const bookingId = chatBookingId ?? 0;
  const draft = chatDrafts[bookingId] ?? "";
  const booking = useServerData(() => getBooking(bookingId), { events: ["booking:updated"] });
  const history = useServerData(() => loadChat(bookingId), { events: ["booking:updated"] });
  const [live, setLive] = useState<ChatMessage[]>([]);
  const [sending, setSending] = useState(false);
  const [message, setMessage] = useState("");

  // a message that arrives while the screen is open; the one the user sends is added from the server's answer
  useSocketEvent<{ bookingId: number; message: { id: number; senderId: number; body: string; sentAt: string } }>("chat:message", (event) => {
    if (event.bookingId !== bookingId) return;
    const arrived: ChatMessage = { ...event.message, mine: event.message.senderId === me?.id };
    setLive((current) => (current.some((item) => item.id === arrived.id) ? current : [...current, arrived]));
  });

  // the same array until a message arrives, so typing in the composer does not make React walk the list again
  const loaded = history.data?.messages;
  const messages = useMemo(() => [...(loaded ?? []), ...live.filter((item) => !loaded?.some((known) => known.id === item.id))].sort((a, b) => a.id - b.id), [loaded, live]);
  const chatOpen = history.data?.chatOpen ?? false;
  // a driver who opens a pending request: the passenger, the points and the fare, with Accept / Reject on top of the chat (F54)
  const pendingRequest = isDriver && booking.data?.status === "pending" ? booking.data : null;
  const other = booking.data ? (isDriver ? booking.data.passenger : booking.data.ride.driver) : undefined;

  const setDraft = (text: string) => setChatDrafts({ ...chatDrafts, [bookingId]: [...text].slice(0, CHAT_MAX_LENGTH).join("") });

  const send = async () => {
    const check = validateChatMessage(draft);
    if (!check.ok) {
      // a blank message is ignored silently; only an over-long one says so
      if (check.reason === "tooLong") setMessage(tr("Messages are limited to 1,000 characters.", "الرسالة لا تتجاوز 1000 حرف."));
      return;
    }
    setSending(true);
    setMessage("");
    try {
      const sent = await sendMessage(bookingId, check.text);
      setLive((current) => (current.some((item) => item.id === sent.id) ? current : [...current, sent]));
      setDraft("");
    } catch (error) {
      setMessage(errorMessage(error, tr));
      // the chat closed (the passenger boarded, the booking ended): read it again to show the closed state
      if (error instanceof ApiError && error.code === "CHAT_CLOSED") void history.reload();
    }
    setSending(false);
  };

  const answered = (accepted: boolean) => {
    setMessage("");
    if (accepted) {
      void booking.reload();
      void history.reload();
    } else back();
  };
  const answerFailed = (failure: unknown) => {
    setMessage(answerFailure(failure, tr, () => void booking.reload()));
  };

  if (chatBookingId === null) return <View style={styles.chatScreen}><Txt size={14} color={palette.muted}>{tr("Choose a conversation first.", "اختر محادثة أولاً.")}</Txt></View>;

  return (
    <View style={styles.chatScreen}>
      {pendingRequest ? (
        <Card style={{ flexShrink: 0, padding: 14, gap: 10 }}>
          {/* the person row is flex: 1, which collapses on this fixed-height page: give it its height */}
          <View style={{ minHeight: 52 }}>
            <PersonLine person={pendingRequest.passenger} trailing={<RequestChip expiresAt={pendingRequest.expiresAt} />} />
          </View>
          <Txt size={12} color={palette.muted} numberOfLines={2} style={{ textAlign: rtl ? "right" : "left" }}>
            {pendingRequest.pickup.address} → {pendingRequest.dropoff.address}
          </Txt>
          <Line label={tr("Fare for this passenger", "أجرة هذا الراكب")} value={fareRangeText(pendingRequest.fareRange, tr)} />
          <RequestActions request={pendingRequest} onAnswered={answered} onFailed={answerFailed} />
        </Card>
      ) : other ? (
        // its own height (the person row is flex: 1 and would otherwise take the free space and push the name down)
        <View style={{ minHeight: 52, flexShrink: 0 }}>
          <PersonLine person={other} />
        </View>
      ) : null}
      {history.error && history.data === null ? <Notice>{errorMessage(history.error, tr)}</Notice> : null}
      {history.data && messages.length === 0 ? <Txt size={13} color={palette.muted}>{tr("No messages yet. Say hello.", "لا توجد رسائل بعد. ابدأ بالتحية.")}</Txt> : null}
      <ChatMessages messages={messages} rtl={rtl} />
      {message ? <Notice>{message}</Notice> : null}
      {history.data && !chatOpen ? (
        <Notice>{tr("Chat closed", "المحادثة مغلقة")}</Notice>
      ) : (
        <>
          <View style={[styles.chatComposer, rtl && { flexDirection: "row-reverse" }]}>
            <TextInput
              value={draft}
              onChangeText={setDraft}
              placeholder={tr("Write a message…", "اكتب رسالة…")}
              placeholderTextColor={palette.placeholder}
              multiline
              accessibilityLabel={tr("Message", "الرسالة")}
              style={[styles.chatInput, rtl && { textAlign: "right", writingDirection: "auto" }]}
            />
            <Pressable
              accessibilityRole="button"
              accessibilityLabel={tr("Send message", "إرسال الرسالة")}
              accessibilityState={{ disabled: sending }}
              disabled={sending}
              onPress={() => void send()}
              style={[styles.sendButton, { backgroundColor: accent.main }]}
            >
              <AppIcon name="send" color={palette.white} size={18} />
            </Pressable>
          </View>
          <Txt size={11} color={palette.muted} style={{ textAlign: rtl ? "left" : "right" }}>{characters(draft)}/1000</Txt>
        </>
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  chatScreen: {
    flex: 1,
    paddingHorizontal: 18,
    paddingTop: 4,
    paddingBottom: 12,
    gap: 12,
  },
  chatHistory: {
    flexGrow: 1,
    justifyContent: "flex-end",
    gap: 10,
    paddingVertical: 10,
  },
  chatBubble: {
    maxWidth: "84%",
    paddingVertical: 10,
    paddingHorizontal: 14,
    borderRadius: 18,
    gap: 4,
  },
  chatBubbleMine: {
    alignSelf: "flex-end",
    borderBottomRightRadius: 5,
  },
  chatBubbleOther: {
    alignSelf: "flex-start",
    backgroundColor: palette.white,
    borderWidth: 1,
    borderColor: palette.line,
    borderBottomLeftRadius: 5,
  },
  chatComposer: {
    flexDirection: "row",
    alignItems: "flex-end",
    gap: 9,
  },
  chatInput: {
    flex: 1,
    minHeight: 48,
    maxHeight: 110,
    borderRadius: 23,
    backgroundColor: palette.white,
    borderWidth: 1,
    borderColor: palette.line,
    paddingHorizontal: 15,
    paddingTop: 12,
    fontSize: 14,
    color: palette.text,
  },
  sendButton: {
    width: 48,
    height: 48,
    borderRadius: 24,
    alignItems: "center",
    justifyContent: "center",
  },
});
