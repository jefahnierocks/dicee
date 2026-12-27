/**
 * RoomDirectory - Hibernation-Safe Room Management
 *
 * Storage-first pattern: persist BEFORE broadcast.
 * Lazy loading: load from storage on first access.
 *
 * This module provides a RoomDirectory abstraction that survives Durable Object
 * hibernation by persisting room data to storage before any broadcasts.
 *
 * @example
 * ```typescript
 * const roomDirectory = createRoomDirectory(ctx.storage);
 *
 * // Upsert persists THEN you can safely broadcast
 * await roomDirectory.upsert(roomInfo);
 * this.broadcast({ type: 'room_update', room: roomInfo });
 *
 * // After hibernation wake, rooms are restored from storage
 * const rooms = await roomDirectory.getAll();
 * ```
 */

import { ROOM_CLEANUP_MS, type RoomInfo } from '@dicee/shared';
import { PAUSE_TIMEOUT_MS } from '../types';

// Re-export RoomInfo from shared for convenience
export type { RoomInfo };

const STORAGE_KEY = 'lobby:activeRooms';

/** How long a finished game stays listed as a recent result */
export const FINISHED_ROOM_TTL_MS = 60 * 1000;

/** Longest a room may go without any update before the lobby drops it */
export const IDLE_ROOM_TTL_MS = 24 * 60 * 60 * 1000;

/**
 * When the lobby should stop listing a room if no further update arrives.
 *
 * GameRoom normally reports its own end, but that report can be missed, and an
 * empty waiting room never sends one. The directory therefore expires entries
 * itself. A room that is still alive lists itself again with its next update.
 */
export function getRoomExpiry(room: RoomInfo): number {
	if (room.status === 'finished') return room.updatedAt + FINISHED_ROOM_TTL_MS;
	if (room.status === 'paused') {
		// Leave GameRoom time to report its own pause timeout first
		return (room.pausedAt ?? room.updatedAt) + PAUSE_TIMEOUT_MS + FINISHED_ROOM_TTL_MS;
	}
	if (room.status === 'waiting' && room.playerCount === 0 && room.spectatorCount === 0) {
		return room.updatedAt + ROOM_CLEANUP_MS;
	}
	return room.updatedAt + IDLE_ROOM_TTL_MS;
}

/**
 * RoomDirectory interface - storage-first room management
 */
export interface RoomDirectory {
	/** Get all rooms (loads from storage if needed) */
	getAll(): Promise<RoomInfo[]>;

	/** Get public rooms only (filtered) */
	getPublic(): Promise<RoomInfo[]>;

	/** Get a specific room by code */
	get(code: string): Promise<RoomInfo | null>;

	/** Upsert a room - persists to storage BEFORE returning */
	upsert(room: RoomInfo): Promise<{ success: true } | { success: false; error: string }>;

	/** Remove a room by code */
	remove(code: string): Promise<void>;

	/** Remove every expired room - persists to storage BEFORE returning the removed codes */
	removeExpired(now: number): Promise<string[]>;

	/** Earliest time any listed room expires (null when the directory is empty) */
	nextExpiry(): Promise<number | null>;

	/** Invalidate cache (forces reload from storage on next access) */
	invalidateCache(): void;

	/** Get the number of rooms (loads from storage if needed) */
	size(): Promise<number>;
}

/**
 * Create a RoomDirectory instance with storage-first semantics.
 *
 * The directory maintains an in-memory cache that is lazy-loaded from storage.
 * All mutations (upsert, remove) persist to storage BEFORE returning.
 *
 * @param storage - Durable Object storage instance
 * @returns RoomDirectory instance
 */
export function createRoomDirectory(storage: DurableObjectStorage): RoomDirectory {
	// In-memory cache (null = not loaded yet)
	let rooms: Map<string, RoomInfo> | null = null;

	/**
	 * Load rooms from storage (lazy, called on first access)
	 */
	async function load(): Promise<Map<string, RoomInfo>> {
		if (rooms === null) {
			const stored = await storage.get<[string, RoomInfo][]>(STORAGE_KEY);
			rooms = new Map(stored ?? []);
		}
		return rooms;
	}

	/**
	 * Persist rooms to storage
	 */
	async function persist(): Promise<void> {
		if (rooms === null) return;
		await storage.put(STORAGE_KEY, [...rooms.entries()]);
	}

	return {
		async getAll(): Promise<RoomInfo[]> {
			const map = await load();
			return Array.from(map.values());
		},

		async getPublic(): Promise<RoomInfo[]> {
			const all = await this.getAll();
			return all.filter((r) => r.isPublic);
		},

		async get(code: string): Promise<RoomInfo | null> {
			const map = await load();
			return map.get(code) ?? null;
		},

		async upsert(room: RoomInfo): Promise<{ success: true } | { success: false; error: string }> {
			// Validate required fields
			if (!room.code || typeof room.code !== 'string') {
				return { success: false, error: 'Room code is required' };
			}

			const map = await load();
			const existing = map.get(room.code);

			// Preserve createdAt from existing room, set updatedAt to now
			const roomWithTimestamps: RoomInfo = {
				...room,
				createdAt: existing?.createdAt ?? room.createdAt ?? Date.now(),
				updatedAt: Date.now(),
			};

			map.set(room.code, roomWithTimestamps);

			// STORAGE-FIRST: Persist before returning
			await persist();

			return { success: true };
		},

		async remove(code: string): Promise<void> {
			const map = await load();
			const existed = map.delete(code);

			if (existed) {
				// STORAGE-FIRST: Persist before returning
				await persist();
			}
		},

		async removeExpired(now: number): Promise<string[]> {
			const map = await load();
			const expired = [...map.values()].filter((room) => getRoomExpiry(room) <= now);
			if (expired.length === 0) return [];

			for (const room of expired) map.delete(room.code);

			// STORAGE-FIRST: Persist before returning
			await persist();

			return expired.map((room) => room.code);
		},

		async nextExpiry(): Promise<number | null> {
			const map = await load();
			if (map.size === 0) return null;
			return Math.min(...[...map.values()].map(getRoomExpiry));
		},

		invalidateCache(): void {
			rooms = null;
		},

		async size(): Promise<number> {
			const map = await load();
			return map.size;
		},
	};
}
