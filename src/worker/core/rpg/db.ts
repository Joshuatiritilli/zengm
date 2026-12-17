// Franchise RPG persistence. RPG data lives in its own IndexedDB database per league ("rpg-league{lid}") rather than
// in ZenGM's league database, so ZenGM's own schema version and migrations are untouched and upstream updates can be
// merged without conflicts. See docs/rpg/DATABASE_SCHEMA.md.

import { deleteDB, openDB } from "@dumbmatter/idb";
import type { DBSchema, IDBPDatabase } from "@dumbmatter/idb";
import type {
	RpgCharacter,
	RpgConversation,
	RpgMemory,
	RpgMessage,
	RpgNegotiation,
	RpgRelationship,
	RpgUsageRecord,
} from "../../../common/rpgTypes.ts";
import { g } from "../../util/index.ts";

export const RPG_DATABASE_VERSION = 4;

export interface RpgDB extends DBSchema {
	meta: {
		key: string;
		value: unknown;
	};
	characters: {
		key: string;
		value: RpgCharacter;
		indexes: {
			role: string;
		};
	};
	conversations: {
		key: number;
		value: RpgConversation;
		indexes: {
			characterId: string;
		};
	};
	messages: {
		key: number;
		value: RpgMessage;
		indexes: {
			conversationId: number;
		};
	};
	usage: {
		key: number;
		value: RpgUsageRecord;
	};
	memories: {
		key: number;
		value: RpgMemory;
		indexes: {
			characterId: string;
		};
	};
	relationships: {
		key: string;
		value: RpgRelationship;
		indexes: {
			fromId: string;
			toId: string;
		};
	};
	negotiations: {
		key: number;
		value: RpgNegotiation;
		indexes: {
			characterId: string;
		};
	};
}

export const getRpgDbName = (lid: number) => `rpg-league${lid}`;

// Each migration upgrades the schema from version (index) to version (index + 1). Add new ones to the end, never
// change old ones.
const migrations: ((db: IDBPDatabase<RpgDB>) => void)[] = [
	// 0 -> 1: initial schema
	(db) => {
		db.createObjectStore("meta");
		const characters = db.createObjectStore("characters", { keyPath: "id" });
		characters.createIndex("role", "role");
		const conversations = db.createObjectStore("conversations", {
			keyPath: "id",
			autoIncrement: true,
		});
		conversations.createIndex("characterId", "characterId");
		const messages = db.createObjectStore("messages", {
			keyPath: "id",
			autoIncrement: true,
		});
		messages.createIndex("conversationId", "conversationId");
		db.createObjectStore("usage", { keyPath: "id", autoIncrement: true });
	},
	// 1 -> 2: long-term character memories (notes and commitments)
	(db) => {
		const memories = db.createObjectStore("memories", {
			keyPath: "id",
			autoIncrement: true,
		});
		memories.createIndex("characterId", "characterId");
	},
	// 2 -> 3: directional relationships between characters (and with the player)
	(db) => {
		const relationships = db.createObjectStore("relationships", {
			keyPath: "id",
		});
		relationships.createIndex("fromId", "fromId");
		relationships.createIndex("toId", "toId");
	},
	// 3 -> 4: trade negotiations (offers, the engine's verdicts, outcomes)
	(db) => {
		const negotiations = db.createObjectStore("negotiations", {
			keyPath: "id",
			autoIncrement: true,
		});
		negotiations.createIndex("characterId", "characterId");
	},
];

let cached:
	| {
			lid: number;
			db: IDBPDatabase<RpgDB>;
	  }
	| undefined;

export const openRpgDb = async (lid: number) => {
	const db = await openDB<RpgDB>(getRpgDbName(lid), RPG_DATABASE_VERSION, {
		upgrade(db, oldVersion) {
			for (
				let version = oldVersion;
				version < RPG_DATABASE_VERSION;
				version++
			) {
				migrations[version]!(db);
			}
		},
		blocking() {
			// Another tab wants to upgrade, so let it
			db.close();
			if (cached?.db === db) {
				cached = undefined;
			}
		},
	});
	return db;
};

// Database for the league that is currently loaded
export const getRpgDb = async () => {
	const lid = g.get("lid");
	if (lid === undefined) {
		throw new Error("No league loaded");
	}
	if (cached && cached.lid === lid) {
		return cached.db;
	}
	if (cached) {
		cached.db.close();
	}
	const db = await openRpgDb(lid);
	cached = { lid, db };
	return db;
};

export const closeRpgDb = (lid?: number) => {
	if (cached && (lid === undefined || cached.lid === lid)) {
		cached.db.close();
		cached = undefined;
	}
};

export const deleteRpgDb = async (lid: number) => {
	closeRpgDb(lid);
	await deleteDB(getRpgDbName(lid));
};
