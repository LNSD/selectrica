// An agent that talks on the disposable server, for the journeys that need conversations.
import { expect } from 'vitest';
import { get, post } from '../bounds/server';

type Of = { readonly server: { readonly url: string }; readonly signIn: string };

/** Talks with an agent on the server, as the person does in the browser and the agent on its computer. */
export const talker = async ({ server, signIn }: Of, name = 'Scribe') => {
  const [workspace] = (await get(server.url, '/api/workspaces', signIn)) as Array<{ id: string }>;
  const inside = { 'x-workspace-id': workspace?.id ?? '' };
  const send = (path: string, body: object = {}) => post(server.url, path, body, signIn, inside);
  const { runtimes } = await send('/api/daemon/register', {
    workspace_id: workspace?.id,
    daemon_id: `talking-${name}`,
    device_name: 'talking',
    runtimes: [{ name: 'Claude (talking)', type: 'claude', status: 'online' }],
  });
  const runtime = (runtimes as Array<{ id: string }>)[0]?.id;
  const agent = await send('/api/agents', {
    name,
    runtime_id: runtime,
    visibility: 'workspace',
  });
  /** The agent takes the message that waits. */
  const take = async () => {
    // The server gives a computer it has not heard from for a while no work, and a journey can outlast that.
    await send('/api/daemon/heartbeat', { runtime_id: runtime });
    const { task } = await send(`/api/daemon/runtimes/${runtime}/tasks/claim`);
    const { id } = task as { id: string };
    await send(`/api/daemon/tasks/${id}/start`);
    return {
      tell: (...messages: ReadonlyArray<object>) =>
        send(`/api/daemon/tasks/${id}/messages`, { messages }),
      complete: (output: string) => send(`/api/daemon/tasks/${id}/complete`, { output }),
      fail: (failure_reason: string) =>
        send(`/api/daemon/tasks/${id}/fail`, { error: 'raw words', failure_reason }),
    };
  };
  /** The agent takes the message that waits and answers it with `output`. */
  const answer = async (output: string) => {
    await (await take()).complete(output);
  };
  return {
    id: String(agent.id),
    take,
    say: (chat: string, content: string) =>
      send(`/api/chat/sessions/${chat}/messages`, { content }),
    make: async (title: string) =>
      String((await send('/api/chat/sessions', { agent_id: agent.id, title })).id),
    answer,
    /** The agent takes the message that waits and has written `content` so far. */
    write: async (content: string) => {
      await (await take()).tell({ seq: 1, type: 'text', content });
    },
    /** Says `content` in a conversation, which the agent answers with `output`. */
    talk: async (chat: string, content: string, output: string) => {
      await send(`/api/chat/sessions/${chat}/messages`, { content });
      await answer(output);
    },
    /** Deletes a conversation, as in the browser. */
    remove: async (chat: string) => {
      const reply = await fetch(`${server.url}/api/chat/sessions/${chat}`, {
        method: 'DELETE',
        headers: { authorization: `Bearer ${signIn}`, ...inside },
      });
      expect(reply.ok).toBe(true);
    },
    /** Archives a conversation, as in the browser. */
    archive: async (chat: string) => {
      const reply = await fetch(`${server.url}/api/chat/sessions/${chat}/archive`, {
        method: 'PATCH',
        headers: {
          authorization: `Bearer ${signIn}`,
          'content-type': 'application/json',
          ...inside,
        },
        body: JSON.stringify({ archived: true }),
      });
      expect(reply.ok).toBe(true);
    },
    /** Puts the agent away, after which it takes no message, or brings it back. */
    setAway: (isAway: boolean) => send(`/api/agents/${agent.id}/${isAway ? 'archive' : 'restore'}`),
    /** What the server holds of a conversation, from the oldest. */
    history: async (chat: string) => {
      const page = (await get(
        server.url,
        `/api/chat/sessions/${chat}/messages/page?limit=50`,
        signIn,
        inside,
      )) as { messages: Array<{ content: string }> };
      return page.messages.map(({ content }) => content);
    },
    /** Reads a conversation, as opening it in the browser does. It answers with no body. */
    read: async (chat: string) => {
      const reply = await fetch(`${server.url}/api/chat/sessions/${chat}/read`, {
        method: 'POST',
        headers: { authorization: `Bearer ${signIn}`, ...inside },
      });
      expect(reply.status).toBe(204);
    },
    /** The titles of the conversations with this agent. */
    titles: async () => {
      const chats = (await get(server.url, '/api/chat/sessions', signIn, inside)) as Array<{
        agent_id: string;
        title: string;
      }>;
      return chats.filter(({ agent_id }) => agent_id === agent.id).map(({ title }) => title);
    },
    /** Every conversation with this agent, the archived ones too, in the server's order. */
    chats: async () => {
      const chats = (await get(
        server.url,
        '/api/chat/sessions?status=all',
        signIn,
        inside,
      )) as Array<{ agent_id: string; id: string; title: string; status: string; pinned: boolean }>;
      return chats.filter(({ agent_id }) => agent_id === agent.id);
    },
    unread: async (chat: string) => {
      const chats = (await get(server.url, '/api/chat/sessions', signIn, inside)) as Array<{
        id: string;
        unread_count: number;
      }>;
      return chats.find(({ id }) => id === chat)?.unread_count;
    },
  };
};
