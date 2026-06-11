import { start } from '../shared.mjs';

// BUG (BOLA / IDOR): GET /notes/:id authorizes nothing at the object level.
// Any authenticated user can read ANY note by id, including other users'
// private notes. The owner check is missing.
const canReadNote = () => true;

start(canReadNote);
