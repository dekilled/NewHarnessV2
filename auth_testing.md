# Auth Testing Playbook (AI Harness)

Single-user app. Two login methods: (1) email/password JWT (httpOnly cookies access_token + refresh_token), (2) Emergent-managed Google login restricted to ADMIN_EMAIL / GOOGLE_ALLOWED_EMAILS (cookie session_token, stored in db.user_sessions).
Credentials: see /app/memory/test_credentials.md

## Step 1: SQLite (backend/data/harness.db or SQLITE_PATH)
sqlite3 backend/data/harness.db "select json_extract(doc,'$.email'), json_extract(doc,'$.password_hash') from c_users"
Verify bcrypt hash starts with $2b$, indexes: users.email unique, users.user_id unique, login_attempts.identifier.

## Step 2: API (JWT)
API=https://harness-lab.preview.emergentagent.com/api
curl -c cookies.txt -X POST $API/auth/login -H "Content-Type: application/json" -d '{"email":"<ADMIN_EMAIL>","password":"<ADMIN_PASSWORD>"}'
curl -b cookies.txt $API/auth/me
curl -b cookies.txt $API/projects    # 200
curl $API/projects                    # 401 without cookie
Bearer header also works: -H "Authorization: Bearer <access_token cookie value>"
5 failed logins for same ip+email -> 429 lockout 15 min.
State-changing requests with a foreign or "null" Origin header -> 403.

## Step 3: Google session (test via DB-injected session)
mongosh --eval "
use('test_database');
var u = db.users.findOne({email: '<ADMIN_EMAIL>'});
db.user_sessions.insertOne({user_id: u.user_id, session_token: 'test_session_' + Date.now(), expires_at: new Date(Date.now()+7*24*3600*1000), created_at: new Date()});
"
curl $API/auth/me -H "Authorization: Bearer <session_token>"
Browser: add cookie session_token (domain harness-lab.preview.emergentagent.com, path /, httpOnly, secure, sameSite None) then load /.

## Step 4: Browser
/login page -> email/password -> cockpit loads. Logout button in top bar returns to /login. Unauthenticated visit to / or /config redirects to /login.

Clean up: db.user_sessions.deleteMany({session_token: /test_session/})
