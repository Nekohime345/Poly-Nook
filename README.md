# Poly Nook

**A cozy gallery for sharing Blender creations.** Browse models, inspect their details, preview GLB files in 3D, and download the original Blender projects.

## Live demo

**[Visit Poly Nook](https://poly-nook.vercel.app/)**

The gallery is public. Model submissions are available to people with the private submission code.

## What it does

- Browse and search a curated gallery by category.
- Open a model details panel with its creator, description, category, and file information.
- Interactively preview models when a GLB preview is available; GLTF previews are converted to GLB in the submitter's browser.
- Download the original `.blend` project.
- Submit a `.blend` file and optional `.glb` preview through the website.
- Store submissions in Google Drive, organized into a folder for each model.
- Publish a weekly Blender challenge and collect challenge entries on the website.
- Sign in with Discord to track creator profiles, challenge completions, and weekly streaks.
- Browse the public creator leaderboard and see a creator's own published models on their profile.
- Create private model collections on your profile to group related posts and manage them together.

Submissions are published automatically. The owner’s Google Drive connection is used for storage; submitters do not need to connect their own Drive accounts.

## Built with

- Next.js and React
- TypeScript
- Google Drive API for model files and metadata
- Cloud Firestore for challenge and submission records
- Vercel for hosting
- `<model-viewer>` for interactive GLB previews

## Run locally

1. Install dependencies with `npm install`.
2. Copy `.env.example` to `.env.local` and add the required server-side values.
3. Start the development server:

   ```bash
   npm run dev
   ```

4. Open [http://localhost:3000](http://localhost:3000).

To connect Google Drive locally, configure `http://localhost:3000/api/google-drive/callback` as an authorized redirect URI for the Google OAuth web client, start the development server, and visit [http://localhost:3000/api/google-drive/connect](http://localhost:3000/api/google-drive/connect). The callback page returns a refresh token for the server environment. Keep `.env.local` and all tokens private.

## Environment variables

Set these as server-side environment variables in Vercel. Do not prefix them with `NEXT_PUBLIC_` or commit their values.

| Variable | Purpose |
| --- | --- |
| `GOOGLE_CLIENT_ID` | Google OAuth web client ID |
| `GOOGLE_CLIENT_SECRET` | Google OAuth web client secret |
| `GOOGLE_REFRESH_TOKEN` | Refresh token for the owner’s Drive connection |
| `POLY_NOOK_SUBMISSION_CODE` | Private code required to submit a model |
| `GOOGLE_OAUTH_REDIRECT_URI` | OAuth callback URL; local development defaults to `http://localhost:3000/api/google-drive/callback` |
| `GOOGLE_DRIVE_FOLDER_ID` | Optional ID of a Drive folder accessible to the app; leave unset to let Poly Nook create its model folders |
| `FIREBASE_PROJECT_ID` | Firebase project ID used by the server |
| `FIREBASE_CLIENT_EMAIL` | Firebase Admin service account email |
| `FIREBASE_PRIVATE_KEY` | Firebase Admin service account private key; keep server-side and private |
| `KITE_CHALLENGE_SECRET` | Shared secret required by Kite to publish weekly challenges |

After changing Vercel environment variables, redeploy the project. Google OAuth apps in External Testing issue refresh tokens that expire after seven days; move the consent screen to Production for ongoing use.

## Weekly challenges

The public challenge page is `/challenge`; its archive of completed weekly prompts and submissions is `/challenges`. Challenge weeks run from Monday 08:00 through the following Monday 07:59 Manila time, matching Kite's Monday `0 0 * * 1` UTC schedule. Kite can publish the weekly prompt with `POST /api/challenges`, using `Authorization: Bearer <KITE_CHALLENGE_SECRET>` and a JSON body containing `title`, `prompt`, optional `rules` and `inspiration`, and an optional `challengeDate` (`YYYY-MM-DD`, the Monday starting the challenge week). A week can only be created once; if the endpoint returns `created: false`, Kite should not announce it as a new challenge. For end-to-end testing only, include `"testMode": true` to replace the current challenge and return `created: true` on each run; remove that flag after testing to prevent repeated overwrites and Discord announcements. Challenge submissions are stored in Firestore and their model files remain in Google Drive.

The public leaderboard is `/leaderboard`; creators rank by challenge weeks completed, with current streak as the tiebreaker. A signed-in creator's `/profile` also shows their published gallery models and challenge history. Model files submitted while signed in are associated with that Discord account; older or guest submissions remain attributed by the name entered in the submission form.

Signed-in creators can edit model details, replace their `.blend` or GLB preview, or remove their submissions from their profile. Guest submissions stay public under the entered name but are not linked to a profile and cannot be managed from Poly Nook. To preview a `.gltf`, select it and all referenced `.bin` and texture files together; the browser converts the selected scene to a single `.glb` before uploading it. No third-party converter is used.

Signed-in creators can also create private collections from their profile, add their published models to multiple collections, and filter the model list by collection. Collections store references in Firestore and do not copy model files in Google Drive.

Creator profiles use Discord OAuth with the `identify` scope. In the Discord Developer Portal, open your application's **OAuth2** settings and add these redirect URLs:

- Local: `http://localhost:3000/api/auth/discord/callback`
- Production: `https://poly-nook.vercel.app/api/auth/discord/callback`

Set the following server-side environment variables in Vercel (Production and Preview as needed), and in `.env.local` for local development:

| Variable | Value |
| --- | --- |
| `DISCORD_CLIENT_ID` | Application ID from the Discord Developer Portal |
| `DISCORD_CLIENT_SECRET` | Client secret from the Discord Developer Portal; keep it private |
| `DISCORD_OAUTH_REDIRECT_URI` | The exact callback URL for that environment |
| `DISCORD_SESSION_SECRET` | A private random string with at least 32 characters |

Do not send secrets in chat or commit them to GitHub. After setting Vercel variables, redeploy. Signed-in creators can view `/profile`; weekly challenge submissions require Discord sign-in and are recorded against the creator's Discord account in Firestore. Standard gallery submissions continue to use the existing submission code.

## Project structure

- `src/app/page.tsx` — public gallery and model details panel
- `src/app/submit/page.tsx` — model submission form
- `src/app/api/google-drive/` — Drive connection, uploads, gallery listing, and file delivery
- `src/app/privacy/page.tsx` — privacy policy
