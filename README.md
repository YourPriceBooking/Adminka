# Create React App - bootstrapped with [Create React App](https://github.com/facebook/create-react-app).

## The application is not allowed to run through npm!!!!!

## Available Scripts - In the project directory, you can run:

- `yarn` installs all packages to node_modules from package.json and yarn.lock.
- `yarn add package` adds package dependencies.
- `yarn add -D package` adds package devDependencies.
- `yarn remove package` removes package from dependencies.

- `yarn start` Runs the app in the development mode. [http://localhost:3000](http://localhost:3000)
- `yarn test` - Launches the test runner in the interactive watch mode.
  [running tests](https://facebook.github.io/create-react-app/docs/running-tests)
- `yarn build` - Builds the app for production to the `build` folder.

[deployment](https://facebook.github.io/create-react-app/docs/deployment)
[Create React App documentation](https://facebook.github.io/create-react-app/docs/getting-started).
[React documentation](https://reactjs.org/).

version 0.1.1

Порядок роботи з GitHub

1. Створюєте нову гілку від main:

- git checkout main
- git pull origin main
- git checkout -b feature/abc123

2. Робите зміни у своїй гілці

- git add .
- git commit -m "Короткий опис змін (ТЗ, задача тощо)"

3. Перед відправкою оновлюєте dev і робите rebase:

- git checkout main
- git pull origin main
- git checkout feature/abc123 git rebase main

4. Перевіряєте, що все працює:

- Код компілюється / білд збирається
- Зміни на місці

5. Відправляєте свою гілку в репозиторій:

- git push --force-with-lease origin feature/abc123

6. Створюєте Merge Request (Pull Request) у main

- У полі “Merge method” вибираєте “Squash and merge” Перейди на GitHub
- Відкрий репозиторій → вкладка Pull Requests (GitHub) або Merge Requests (GitLab)
- Натисни “New Pull Request” або “Create Merge Request”

- Після мерджу можна видалити свою гілку

```

```

## Editing media on published blog articles

Set `REACT_APP_BLOG_MEDIA_GATEWAY_PATH` in the production build environment
(the deployment links the shared `.env.production`). Use the verified,
same-origin PATCH route prefix without the article ID or `/:id`.
For example, if the deployed route is `/admin-gateway/post/update-post-media/:id`,
set the variable to `/admin-gateway/post/update-post-media`. This is an example,
not an installed route. Without a valid path, published media controls stay off.

The gateway must verify the Adminka bearer token and blog edit permission
before forwarding multipart data to Blog API. It must discard any inbound
`X-Blog-Media-Gateway` value and add the trusted header server-side only.
Never place the gateway secret in a React environment variable. Keep the
Blog API response status and JSON body intact; the editor expects
`{ "status": "success", "code": 200, ... }` after a committed save.
Ordinary article saves, new posts, and public reads are unchanged.

Deploy and verify the gateway before merging the frontend (merging to
`main` triggers deployment). Confirm in staging that an authorized save
persists after reload and an unauthorized save is rejected.

### Large photo edits on published articles

Deploy Blog API support for `articlePhotoBatches` first. Check the capabilities
response for `batchSize: 12` and `maxInline: 100` with existing article media enabled.
The editor counts photos in the body separately from the cover and reuses saved
URLs. New files still require **Insert Image into Article**, alt text and the
existing 500 KB per-file limit. More than 12 new files use sequential requests
through the same authenticated gateway. Only the last request includes the edit.
A server without this capability keeps the earlier 12-file and 50-photo limits.

On an isolated test article, replace 30 photos. Confirm removal once, check
requests of 12, 12 and 6 files, then reopen and compare the cover, order,
captions and URL. Interrupt a batch, check that the old post remains intact and
retry from the same tab. A refresh discards unsaved local files. If the final
response is lost, check the article in a separate tab before retrying.

## Travel News

The Travel News workspace at `/adminka/blog/travel-news` opens with the current
Adminka session. The browser sends the existing bearer token only to
`/adminka-api/blog/travel-news/desk` on its own origin. There is no additional
editor password or client-side secret to configure.

Deploy the Express Travel News service and its authenticated Adminka gateway
before merging the frontend. Route both GET and POST to the gateway, excluding
this exact path from SPA fallbacks, redirects and caches. The gateway must
validate the active session and blog editing rights on every request, keep
service credentials server-side, and forward JSON and HTTP statuses intact.

In staging, open the workspace with a Blog editor. Create a draft from a
verified source, edit, save, and reload to confirm persistence. Leave the
mode on Manual during this check. A second editor saving an older revision
must see a conflict (409) and retain their text. An expired session (401) or
revoked access (403) must hide the workspace and prevent further edits.
