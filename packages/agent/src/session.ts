import { prisma } from "@twiggy/database";
import { mergeLoadedState, type GenieState } from "./types";

export interface LoadedSession {
  sessionId: string;
  sessionKey: string;
  state: GenieState;
  history: Array<{ role: "user" | "assistant"; content: string }>;
}

export async function loadOrCreateSession(userId: string, sessionKey: string): Promise<LoadedSession> {
  let session = await prisma.agentSession.findUnique({
    where: { userId_sessionKey: { userId, sessionKey } },
    include: { messages: { orderBy: { createdAt: "asc" }, take: 40 } },
  });
  if (!session) {
    session = await prisma.agentSession.create({
      data: { userId, sessionKey, state: {} },
      include: { messages: { orderBy: { createdAt: "asc" }, take: 40 } },
    });
  }
  const state = mergeLoadedState(session.state);
  const history = session.messages
    .filter((m) => m.role === "user" || m.role === "assistant")
    .map((m) => ({ role: m.role as "user" | "assistant", content: m.content }));
  return { sessionId: session.id, sessionKey, state, history };
}

export async function appendMessage(
  sessionId: string,
  role: "user" | "assistant",
  content: string,
  metadata?: Record<string, unknown>,
): Promise<void> {
  await prisma.agentMessage.create({
    data: {
      sessionId,
      role,
      content,
      metadata: metadata ? (JSON.parse(JSON.stringify(metadata)) as object) : undefined,
    },
  });
}

export async function saveState(sessionId: string, state: GenieState): Promise<void> {
  await prisma.agentSession.update({
    where: { id: sessionId },
    data: { state: JSON.parse(JSON.stringify(state)) as object },
  });
}

export async function listSessionMessages(userId: string, sessionKey: string) {
  const session = await prisma.agentSession.findUnique({
    where: { userId_sessionKey: { userId, sessionKey } },
    include: { messages: { orderBy: { createdAt: "asc" } } },
  });
  if (!session) return null;
  return {
    sessionId: session.sessionKey,
    state: mergeLoadedState(session.state),
    messages: session.messages.map((m) => ({
      id: m.id,
      role: m.role,
      content: m.content,
      createdAt: m.createdAt.toISOString(),
    })),
  };
}
