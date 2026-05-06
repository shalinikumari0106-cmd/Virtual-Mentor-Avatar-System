# Virtual Mentor Avatar System

Virtual Mentor Avatar System is a web app for connecting students with mentor-style experiences for academics, career guidance, finance, and POSH support. The app includes a Node.js/Express backend, a browser-based frontend, Socket.IO for real-time updates, and Supabase support for persistent storage.

## Features

- Student and faculty login and registration flows
- Mentor-style dashboard for faculty users
- Real-time chat and notification support
- Supabase-backed persistence with an in-memory fallback when Supabase is not configured
- Static frontend served directly from the Node.js server

## Project Structure

- `public/` - main frontend pages and client-side assets
- `images/` - avatar and UI images used by the frontend
- `server/` - Express server, database schema, migrations, and tests
- `web3/` - generated web3 helper files
- `frontend/` - additional frontend component files

## Requirements

- Node.js 18 or newer
- npm
- A Supabase project if you want persistent storage

## Setup

1. Open the project root.
2. Go to the server folder.
3. Install dependencies.
4. Create a local `.env` file in `server/`.

Use `server/.env.example` as the template and replace the placeholder values with your own credentials.

## Environment Variables

The backend expects these values in `server/.env`:

- `PORT` - server port, defaults to `3000`
- `JWT_SECRET` - secret used to sign authentication tokens
- `GROQ_API_KEY` - Groq API key for AI features
- `SUPABASE_URL` - Supabase project URL
- `SUPABASE_SERVICE_KEY` - Supabase service role key

If Supabase is not configured, the server can still run with in-memory storage, but data will not persist after restart.

## Run the App

1. Start the backend from `server/`.
2. Open `http://localhost:3000` in your browser.
3. Use `http://localhost:3000/faculty.html` for the faculty dashboard.

The Express server serves the frontend from the `public/` directory and the image assets from `images/`.

## Database

The repository includes schema and migration files under `server/`:

- `server/supabase-schema.sql`
- `server/migrations/2026-04-20-supabase-schema-align.sql`
- `server/migrations/2026-04-24-create-feedback-table.sql`

If you are setting up Supabase from scratch, apply the SQL schema first and then the migrations if needed.

## Scripts

The server package includes these npm scripts:

- `npm start` - start the server
- `npm run dev` - start the server in the same way as `start`

## Notes

- The repository includes a `.gitignore` to keep local secrets, logs, and editor folders out of GitHub.
- The server uses Socket.IO for live updates.
- If you change environment variables or schema files, restart the server afterward.

## License

No license file is included yet. Add one if you want to publish or reuse the project publicly.