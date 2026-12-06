# Android release & update setup

Retail POS checks the public GitHub Releases endpoint and offers an APK download when a newer release is published.

## One-time signing key setup

The release keystore is the permanent Android app identity. Back it up securely in at least two private locations. Never commit the keystore or share its passwords.

On a laptop with Java JDK installed, run:

```bash
keytool -genkeypair -v -keystore ramaspace-retail-pos-release.jks -alias ramaspace-retail-pos -keyalg RSA -keysize 2048 -validity 10000
```

Choose and store the keystore password, key alias, and key password safely. Do not lose this file: future APK updates must use the exact same key.

### Add GitHub Actions secrets

Open repository Settings → Secrets and variables → Actions → New repository secret.

Create these four secrets:

- `ANDROID_KEYSTORE_BASE64`: base64 encoding of the complete `.jks` file.
- `ANDROID_KEYSTORE_PASSWORD`: keystore password.
- `ANDROID_KEY_ALIAS`: `ramaspace-retail-pos` (or the alias you chose).
- `ANDROID_KEY_PASSWORD`: key password.

PowerShell encoding command:

```powershell
[Convert]::ToBase64String([IO.File]::ReadAllBytes(".\\ramaspace-retail-pos-release.jks")) | Set-Clipboard
```

Paste the clipboard value directly into the `ANDROID_KEYSTORE_BASE64` secret. Do not paste it into chat or commit it.

Also ensure the existing `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` Actions secrets are configured.

## Publish a new version

After the signing secrets are configured, create and push a semantic version tag from your laptop:

```bash
git checkout main
git pull
git tag v0.2.1
git push origin v0.2.1
```

The `Build and publish Android release` workflow builds a signed APK and attaches it to a GitHub Release. Use a new, higher version tag for every release (for example `v0.2.2`, then `v0.3.0`).

The app compares the latest release tag with its embedded app version and displays an update banner when a newer APK exists. Tapping the button opens the APK download; Android will ask the user to confirm installation. The user may need to allow installs from the browser used to download the APK.

## Important migration note

Existing CI debug APKs use the Android debug signing identity, not this permanent release key. Android will reject a release APK as an in-place update over a debug-signed install. For the first move to the signed release channel, uninstall the old debug app and install the first signed release. Server-side Supabase data remains intact; device-local settings may be cleared by uninstalling.

After the first signed release is installed, future releases signed with the same keystore can update it without uninstalling.
