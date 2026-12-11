// Applies pending migrations and seeds the Inbox. The Docker image runs this before the server starts.
import { getDb } from "../src/db/client";

getDb();
console.log("Database ready.");
