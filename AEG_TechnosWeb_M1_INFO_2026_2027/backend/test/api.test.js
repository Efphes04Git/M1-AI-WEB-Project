import test from "node:test";
import assert from "node:assert/strict";
import crypto from "node:crypto";
import fsPromises from "node:fs/promises";
import mongoose from "mongoose";
import path from "node:path";
import jwt from "jsonwebtoken";
import { User } from "../src/models/User.js";
import { Track } from "../src/models/Track.js";

const testJwtSecret = crypto.randomBytes(32).toString("hex");
process.env.JWT_SECRET = testJwtSecret;
const { createApp } = await import("../src/app.js");

let server, base;

test.before(async () => {
  server = createApp().listen(0);
  await new Promise((r) => server.once("listening", r));
  base = `http://127.0.0.1:${server.address().port}`;
});

test.after(() => server.close());

test("health sans dépendre de MongoDB", async () => {
  const r = await fetch(base + "/api/health");
  assert.equal(r.status, 200);
  assert.equal((await r.json()).status, "ok");
});

test("schémas Mongoose et relation", () => {
  const u = new User({
    name: "Test",
    email: "TEST@example.com",
    password: "12345678",
  });

  assert.equal(u.email, "test@example.com");
  const t = new Track({
    ownerId: new mongoose.Types.ObjectId(),
    title: "Blues",
    originalName: "b.mp3",
    storedName: "x.mp3",
    mimeType: "audio/mpeg",
    size: 42,
  });
  
  assert.equal(t.title, "Blues");
  assert.equal(Track.schema.path("ownerId").options.ref, "User");
  assert.equal(Track.schema.path("coverStoredName").options.select, false);
  assert.equal(t.toPublic().cover, null);

  const coveredTrack = new Track({
    ownerId: new mongoose.Types.ObjectId(),
    title: "Covered track",
    originalName: "cover.mp3",
    storedName: "audio.mp3",
    mimeType: "audio/mpeg",
    size: 42,
    coverOriginalName: "cover.png",
    coverStoredName: "cover.png",
    coverMimeType: "image/png",
  });

  assert.deepEqual(coveredTrack.toPublic().cover, {
    originalName: "cover.png",
    mimeType: "image/png",
  });
  assert.equal(Track.schema.path("coverMimeType").enumValues.includes("image/svg+xml"), false);
});

function authHeaders(userId) {
  const token = jwt.sign({ sub: userId }, testJwtSecret, { expiresIn: "1h" });
  return { Authorization: `Bearer ${token}` };
}

test("une route protégée renvoie 401 sans JWT", async () => {
  const response = await fetch(`${base}/api/tracks`);

  assert.equal(response.status, 401);
  assert.equal((await response.json()).message, "Authentification requise");
});

test("une route protégée renvoie 401 avec un JWT invalide", async () => {
  const invalidToken = jwt.sign({ sub: "user-id" }, "not-the-test-secret");
  const response = await fetch(`${base}/api/tracks`, {
    headers: { Authorization: `Bearer ${invalidToken}` },
  });

  assert.equal(response.status, 401);
  assert.equal((await response.json()).message, "Jeton invalide ou expiré");
});

test("un upload sans fichier audio renvoie 400", async () => {
  const userId = new mongoose.Types.ObjectId().toString();
  const body = new FormData();
  body.set("title", "Missing audio");

  const response = await fetch(`${base}/api/tracks`, {
    method: "POST",
    headers: authHeaders(userId),
    body,
  });

  assert.equal(response.status, 400);
  assert.equal((await response.json()).message, "Fichier audio requis");
});

test("un upload avec un type MIME audio refusé renvoie 400", async () => {
  const userId = new mongoose.Types.ObjectId().toString();
  const body = new FormData();
  body.set("title", "Invalid MIME");
  body.set("audio", new Blob(["not audio"], { type: "text/plain" }), "invalid.txt");

  const response = await fetch(`${base}/api/tracks`, {
    method: "POST",
    headers: authHeaders(userId),
    body,
  });

  assert.equal(response.status, 400);
  assert.equal((await response.json()).message, "Format audio non accepté");
});

test("le remplacement audio exige un fichier", async () => {
  const userId = new mongoose.Types.ObjectId().toString();
  const response = await fetch(`${base}/api/tracks/${new mongoose.Types.ObjectId()}/audio`, {
    method: "PUT",
    headers: authHeaders(userId),
    body: new FormData(),
  });

  assert.equal(response.status, 400);
  assert.equal((await response.json()).message, "Fichier audio requis");
});

test("le remplacement audio modifie le fichier sans toucher au titre ou à la couverture", async () => {
  const userId = new mongoose.Types.ObjectId().toString();
  const trackId = new mongoose.Types.ObjectId().toString();
  const previousStoredName = `${crypto.randomUUID()}.wav`;
  const uploadsDirectory = path.resolve("data/uploads");
  const previousAudioPath = path.join(uploadsDirectory, previousStoredName);
  await fsPromises.mkdir(uploadsDirectory, { recursive: true });
  await fsPromises.writeFile(previousAudioPath, "old audio");

  const mockTrack = {
    id: trackId,
    title: "Existing title",
    originalName: "original.wav",
    storedName: previousStoredName,
    mimeType: "audio/wav",
    size: 9,
    coverOriginalName: "cover.png",
    coverStoredName: "existing-cover.png",
    coverMimeType: "image/png",
    save: async () => {},
    toPublic() {
      return {
        id: this.id,
        title: this.title,
        originalName: this.originalName,
        mimeType: this.mimeType,
        size: this.size,
        cover: {
          originalName: this.coverOriginalName,
          mimeType: this.coverMimeType,
        },
      };
    },
  };
  const originalFindOne = Track.findOne;
  const observed = { filter: undefined, selection: undefined };
  Track.findOne = (filter) => {
    observed.filter = filter;
    return {
      select: async (selection) => {
        observed.selection = selection;
        return mockTrack;
      },
    };
  };

  let newAudioPath;
  try {
    const body = new FormData();
    body.set("audio", new Blob(["new edited audio"], { type: "audio/wav" }), "edited.wav");
    const response = await fetch(`${base}/api/tracks/${trackId}/audio`, {
      method: "PUT",
      headers: authHeaders(userId),
      body,
    });
    const result = await response.json();

    assert.equal(response.status, 200);
    assert.equal(result.title, "Existing title");
    assert.equal(result.originalName, "edited.wav");
    assert.equal(result.mimeType, "audio/wav");
    assert.deepEqual(result.cover, {
      originalName: "cover.png",
      mimeType: "image/png",
    });
    assert.deepEqual(observed.filter, { _id: trackId, ownerId: userId });
    assert.equal(observed.selection, "+storedName +coverStoredName");
    assert.notEqual(mockTrack.storedName, previousStoredName);
    newAudioPath = path.join(uploadsDirectory, mockTrack.storedName);
    assert.equal(await fsPromises.readFile(newAudioPath, "utf8"), "new edited audio");
    await assert.rejects(fsPromises.access(previousAudioPath));
  } finally {
    Track.findOne = originalFindOne;
    await fsPromises.rm(previousAudioPath, { force: true });
    if (newAudioPath) {
      await fsPromises.rm(newAudioPath, { force: true });
    }
  }
});

test("le remplacement audio n'est pas autorisé pour une piste d'un autre utilisateur", async () => {
  const userId = new mongoose.Types.ObjectId().toString();
  const trackId = new mongoose.Types.ObjectId().toString();
  const originalFindOne = Track.findOne;
  let observedFilter;
  Track.findOne = (filter) => {
    observedFilter = filter;
    return { select: async () => null };
  };

  try {
    const body = new FormData();
    body.set("audio", new Blob(["edited audio"], { type: "audio/wav" }), "edited.wav");
    const response = await fetch(`${base}/api/tracks/${trackId}/audio`, {
      method: "PUT",
      headers: authHeaders(userId),
      body,
    });

    assert.equal(response.status, 404);
    assert.equal((await response.json()).message, "Piste inconnue");
    assert.deepEqual(observedFilter, { _id: trackId, ownerId: userId });
  } finally {
    Track.findOne = originalFindOne;
  }
});

test("la pagination applique page, limit et filtre le propriétaire sans MongoDB", async () => {
  const userId = new mongoose.Types.ObjectId().toString();
  const originalFind = Track.find;
  const originalCountDocuments = Track.countDocuments;
  const observed = { filter: undefined, skip: undefined, limit: undefined };
  const query = {
    sort() {
      return this;
    },
    skip(value) {
      observed.skip = value;
      return this;
    },
    limit(value) {
      observed.limit = value;
      return this;
    },
    select() {
      return this;
    },
    lean() {
      return Promise.resolve([]);
    },
  };

  Track.find = (filter) => {
    observed.filter = filter;
    return query;
  };
  Track.countDocuments = async () => 8;

  try {
    const response = await fetch(`${base}/api/tracks?page=2&limit=3`, {
      headers: authHeaders(userId),
    });
    const result = await response.json();

    assert.equal(response.status, 200);
    assert.deepEqual(result, {
      items: [],
      page: 2,
      limit: 3,
      total: 8,
      pages: 3,
    });
    assert.deepEqual(observed.filter, { ownerId: userId });
    assert.equal(observed.skip, 3);
    assert.equal(observed.limit, 3);
  } finally {
    Track.find = originalFind;
    Track.countDocuments = originalCountDocuments;
  }
});

test("un utilisateur ne peut pas lire l'audio d'une piste appartenant à un autre", async () => {
  const requestingUserId = new mongoose.Types.ObjectId().toString();
  const trackId = new mongoose.Types.ObjectId().toString();
  const originalFindOne = Track.findOne;
  let observedFilter;
  let observedSelection;

  Track.findOne = (filter) => {
    observedFilter = filter;
    return {
      select: async (selection) => {
        observedSelection = selection;
        return null;
      },
    };
  };

  try {
    const response = await fetch(`${base}/api/tracks/${trackId}/audio`, {
      headers: authHeaders(requestingUserId),
    });

    assert.equal(response.status, 404);
    assert.equal((await response.json()).message, "Piste inconnue");
    assert.deepEqual(observedFilter, {
      _id: trackId,
      ownerId: requestingUserId,
    });
    assert.equal(observedSelection, "+storedName");
  } finally {
    Track.findOne = originalFindOne;
  }
});
