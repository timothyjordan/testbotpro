import { start } from '../shared.mjs';

// Object-level authorization: a note is readable only by its owner. A request
// for someone else's note is denied (404, not leaking existence).
const canReadNote = (note, session) => note.ownerId === session.userId;

start(canReadNote);
