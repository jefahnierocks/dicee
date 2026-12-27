/**
 * GlobalLobby room expiry
 *
 * A room whose GameRoom never reports its end must still leave the lobby list,
 * including after the lobby has hibernated and lost its in-memory state.
 */

import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('cloudflare:workers', () => ({
	DurableObject: class {
		constructor(
			protected ctx: unknown,
			protected env: unknown,
		) {}
	},
}));

import { GlobalLobby } from '../GlobalLobby';
import type { RoomStatusUpdate } from '../types';

const NOW = 1700000000000;
const MINUTE = 60 * 1000;

function createState() {
	const data = new Map<string, unknown>();
	const sent: { type: string; payload: { action?: string; code?: string } }[] = [];
	const socket = {
		readyState: WebSocket.OPEN,
		send: (message: string) => sent.push(JSON.parse(message)),
		deserializeAttachment: () => null,
	};
	let alarm: number | null = null;
	const ctx = {
		storage: {
			get: async (key: string) => structuredClone(data.get(key)),
			list: async () => new Map(data),
			put: async (key: string, value: unknown) => void data.set(key, structuredClone(value)),
			setAlarm: async (time: number) => {
				alarm = time;
			},
		},
		getWebSockets: () => [socket],
		setWebSocketAutoResponse: () => undefined,
	};
	return { ctx, sent, getAlarm: () => alarm };
}

function createUpdate(overrides: Partial<RoomStatusUpdate>): RoomStatusUpdate {
	return {
		roomCode: 'ABC123',
		game: 'dicee',
		status: 'paused',
		playerCount: 0,
		spectatorCount: 0,
		maxPlayers: 4,
		roundNumber: 1,
		totalRounds: 13,
		isPublic: true,
		allowSpectators: true,
		players: [],
		hostId: 'host',
		hostName: 'Host',
		updatedAt: Date.now(),
		pausedAt: Date.now(),
		...overrides,
	};
}

async function listedCodes(lobby: GlobalLobby): Promise<string[]> {
	const response = await lobby.fetch(new Request('https://internal/lobby/rooms'));
	const { rooms } = (await response.json()) as { rooms: { code: string }[] };
	return rooms.map((room) => room.code);
}

beforeAll(() => {
	vi.stubGlobal('WebSocketRequestResponsePair', class {});
	vi.spyOn(console, 'log').mockImplementation(() => undefined);
});

afterAll(() => {
	vi.unstubAllGlobals();
	vi.restoreAllMocks();
	vi.useRealTimers();
});

beforeEach(() => {
	vi.useFakeTimers();
	vi.setSystemTime(NOW);
});

describe('GlobalLobby room expiry', () => {
	it('removes an abandoned paused game by alarm after hibernation', async () => {
		const { ctx, sent, getAlarm } = createState();
		await new GlobalLobby(ctx as never, {} as never).updateRoomStatus(createUpdate({}));
		expect(getAlarm()).toBe(NOW + 31 * MINUTE);

		// A new instance shares only durable storage, as after hibernation
		vi.setSystemTime(NOW + 31 * MINUTE);
		await new GlobalLobby(ctx as never, {} as never).alarm();

		expect(sent.at(-1)).toMatchObject({
			type: 'LOBBY_ROOM_UPDATE',
			payload: { action: 'closed', code: 'ABC123' },
		});
	});

	it('clears rooms stored without an alarm when the list is next read', async () => {
		const { ctx } = createState();
		await new GlobalLobby(ctx as never, {} as never).updateRoomStatus(createUpdate({}));

		// No alarm() call: rooms saved by the previous version never had one
		vi.setSystemTime(NOW + 24 * 60 * MINUTE);
		expect(await listedCodes(new GlobalLobby(ctx as never, {} as never))).toEqual([]);
	});

	it('keeps a paused game listed while players can still return', async () => {
		const { ctx } = createState();
		const lobby = new GlobalLobby(ctx as never, {} as never);
		await lobby.updateRoomStatus(createUpdate({ playerCount: 1 }));

		vi.setSystemTime(NOW + 29 * MINUTE);
		expect(await listedCodes(lobby)).toEqual(['ABC123']);
	});

	it('lists a room again when it sends a new update', async () => {
		const { ctx } = createState();
		const lobby = new GlobalLobby(ctx as never, {} as never);
		await lobby.updateRoomStatus(createUpdate({}));
		vi.setSystemTime(NOW + 31 * MINUTE);
		await lobby.alarm();

		await lobby.updateRoomStatus(createUpdate({ status: 'playing', playerCount: 1 }));
		expect(await listedCodes(lobby)).toEqual(['ABC123']);
	});
});
