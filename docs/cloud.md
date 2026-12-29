# Team collaboration

Use Node 24. Open Projects, create a project or choose one you own, save your work and select **Share project**. This copies the current images and annotations to a shared project. The original and its versions remain separate. New team edits affect the shared copy only. Local mode works between browsers on the same computer. Remote teams need an HTTPS deployment with Supabase authentication.

1. Save the owner link from Project controls privately. It grants full control. Browser storage contains links scoped to the current workspace. Clearing site data or choosing Forget can remove your only saved link.
2. Generate an editor or viewer link. Send it privately. For a hosted workspace, sign in first, then open the invitation. Each role has one active link. Creating another link for that role invalidates the previous one. Revoke links disables both guest roles.
3. Editors can annotate, upload images, assign a reviewer by display name, add comments and resolve threads. Viewers can browse the gallery and read discussions. Display names are self-reported. Assignments do not enforce access. Presence counts connected tabs.
4. Saved changes are streamed to connected browsers. If two people edit the same project, the second stale save is rejected. Download the draft, reload and reconcile edits manually. There is no simultaneous merge of strokes.
5. Delete shared copy removes the shared images and discussions for everyone. Revocation cannot recall previously downloaded files.

Use trusted teams. Anyone signed in who has a role link can use that role. There is no individual membership audit or per-user storage quota. Keep registration restricted. Use JPEG images up to 10 MiB each. Plan storage for separate copies. The local database is under `.scene-team`. Never put the database in a public folder.

## Railway service

This configuration runs one Next.js process with a private loopback FastAPI service. The container targets CPU inference. The first model request may need internet access and time to download weights. Use one replica with a writable persistent volume. Do not use ephemeral storage for live data.

1. Follow the Supabase setup in [README](../README.md), including asymmetric JWT signing and the storage policies. Run the schema only on a new database. For an existing installation review and migrate the schema separately.
2. Connect a Railway project to the repository directory containing `Dockerfile` and explicitly select that Dockerfile only for this combined setup. For the split production services, follow [maintenance](maintenance.md) instead. Mount a volume at `/data` before first use. The service writes collaboration data under `/data/team` and training output under `/data/runs`. Keep encrypted backups of the volume and Supabase project. Stop writes before taking a filesystem copy of SQLite, including its WAL.
3. Set both `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_ANON_KEY` for build and runtime. Rebuild after either changes. Configure `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_EMAIL` and `CLOUD_KEY_SECRET` only as runtime secrets. Generate the latter with `openssl rand -base64 32` and keep it stable. Never expose these three values to the browser. Local mode is disabled in the image.
4. Deploy and assign an HTTPS domain to the web port. Use the Railway-provided PORT or 3000. The Python API stays on loopback. Set the Supabase Site URL to the HTTPS origin and allow the paths `/auth/callback` and `/auth/callback?reset=1` there. Verify the owner email before activating admin privileges.
5. Check `/api/inference/health`, sign in with two test accounts, create a project, invite a viewer and an editor, save and revoke. Restart the service and confirm persistence before uploading real datasets. An interrupted training job may need restarting.

The manual **Cloud container** GitHub Actions workflow builds with disposable test configuration and checks health and anonymous access. It never deploys. The browser suite for a running local installation uses `SCENE_LIVE=1` and Playwright in the web directory.

## Mobile workspace

The native client uses the same Supabase project and private images bucket as the hosted web app. Set the following public values in MobileApp/.env before starting Expo or building the app.

| Variable | Value |
| --- | --- |
| EXPO_PUBLIC_SUPABASE_URL | Same project URL as the web deployment |
| EXPO_PUBLIC_SUPABASE_ANON_KEY | Same public client key as the web deployment |
| EXPO_PUBLIC_SCENE_URL | HTTPS Railway origin without any path |

Keep service keys and encryption secrets out of the mobile build. Add mobileapp://auth to the Supabase redirect list for native builds. After changing public variables rebuild the app. Sign in to the same account on desktop and mobile, create a project, import a JPEG and refresh on the other client. Mobile uses optimistic concurrency for project changes. Refresh after a stale update and reapply the change.

The mobile drawer opens shared projects, training and model management in the web browser, which may require a separate sign-in. The native dashboard shows personal projects. Without Supabase, projects remain on the device. Local projects do not migrate automatically. Without the three hosted settings, analysis uses the separately configured Moondream key and sends images to that provider. The browser preview uses browser storage and is intended for small test datasets.

For development, run npm ci in MobileApp, then npx expo start --localhost --port 8097. To test the standalone workspace from web with both development servers running and the Python sample image installed, set SCENE_MOBILE=1 and run npx playwright test mobile.pw.ts. JavaScript bundle exports do not generate signed App Store or Play Store releases.
