# Tars Agent release requirements

## Continuing this delivery task

Before resuming implementation, read the final-stop checklist and the latest sections of `docs/native-delivery-status-20261225.md`. Reconcile them with live acceptance processes and their actual logs before starting duplicate runs. A progress question does not cancel the delivery task. A completed CI job, experiment, or response is not product delivery. Preserve `.state/delivery-hold` while a required gate fails or is unverified; never describe a failed candidate as the current implementation. Record source/build identities, actual results, and the next unresolved gate when execution is interrupted. Do not claim that work continues after a response unless a specific process really remains running.


Prioritize responsiveness, smooth UI and recovery over adding features or reducing APK size. Preserve the user's original desktop chats, configurations and skills. Never commit private credentials, cookies, signing keys, workstation screenshots or runtime state.

Desktop UI tests must use an isolated display (for example Xvfb :97). Never place test windows or overlays on the user's real desktop (DISPLAY=:1), or send test clicks, typing or navigation to it. Clean up isolated test processes after each run.

Before publishing an APK:

- Bundle public UI and noVNC assets through scripts/stage-android-assets.mjs; retain upstream licensing and the bounded codec compatibility adapter.
- Build debug and instrumentation APKs. Desktop rendering/input tests use scripts/start-isolated-desktop.mjs and scripts/test-desktop-quality.mjs; never navigate real desktop chats during automated acceptance. Marker-only model roundtrip tests may create a dedicated background chat without opening it.
- Run scripts/release-check.mjs with TARS_TEST_THREAD, real Tailscale HTTPS TARS_TEST_ENDPOINT, TARS_TEST_ISOLATED_DESKTOP=true, isolated TARS_TEST_ANDROID_ENDPOINT=http://127.0.0.1:3098/ and TARS_TEST_AUTH_ENDPOINT=http://127.0.0.1:3097, a GPU-capable emulator, and the loopback cellular proxy. Check the documented network, startup, authentication, asynchronous view, actual task execution, and performance cases.
- Android and web performance thresholds in the test scripts are mandatory. Do not weaken them just to get a release through. Record the environment and raw results. A failing gate blocks publishing.
- Build/sign and verify the release APK; use scripts/test-signed-android.mjs to confirm fresh startup, pairing, workstation model reply and isolated real-TLS fullscreen/pointer pixels in the emulator without a WebView provider. Run Linux/Windows CI on the exact source commit, then publish the matching APK, source archive and checksums.
- For the rebuilt client, verify-native-release-jni.mjs must accept the exact signed DEX, and test-native-release-startup.mjs plus test-native-release-desktop.mjs must pass on explicitly disposable emulator-5558. Pair the latter to the owned :98 gateway through trusted HTTPS8443. Its injected touch must change actual remote target pixels. Legacy acceptance cannot validate the new client; benchmark's retained classes cannot substitute for shrunk release JNI initialization.
- The developer owns release validation. Do not ask the user to install intermediate APKs or perform testing on behalf of the developer. Normal installation or first authentication is not a substitute for pre-release verification.
- Keep claims limited to tested conditions. Simulator or network shaping results do not establish universal zero-jank performance or physical Windows interoperability.

Use docs/deployment.md for detailed acceptance and deployment steps. Static assets may increase installation size when that improves reliable startup.


The user requires a signed APK of at least 50 MiB. Bundle the actual four-weight offline typography from config/native-fonts.json through scripts/stage-native-fonts.mjs and verify its hashes/licensing; never add filler. Size alone does not establish functional or performance acceptance. Explain system WebView reliance for legacy builds; native release startup must work without a WebView provider. Acceptance must separately cover actual renderer termination, Android target process death, client drafts and pending task receipts across restarts, sustained desktop updates/memory, and realistic connection faults. A passed smoke test or idle settings animation sample does not establish end-to-end desktop fluidity. Keep `.state/delivery-hold` present until the expanded checks have passed and the matching package is reviewed.


For native Android releases also start scripts/start-native-fixture.mjs, run scripts/test-native-android.mjs and scripts/test-native-process-death.mjs. Native sheets must animate within one Activity window while the native desktop SurfaceView presents sustained updates on its own Canvas producer. Verify actual compositor pixels; do not pause desktop updates or create floating Dialog windows to pass the gate. Keep the original animation, stall and memory thresholds. LegacyActivity is debug-only for PWA compatibility checks; it must never be included as the release launcher. Verify the signed native APK starts, pairs and operates without creating a WebView.

For 0.2.1 also verify existing large workstation chat history through real HTTPS, terminal pagination, corrupt/oversized records, foreign cursors and wrong-thread responses. Inspect the native visual gallery. NativeClientTest must wait for a complete changed page, not treat the temporary loading state as a completed page. The real existing chat check is read-only and must never navigate the real desktop.

The debug-only PWA compatibility renderer uses LegacyFrameBridge: original RFB decoding/input stays in WebView while visible desktop pixels are copied locally to an independent native raster SurfaceView. Its acceptance must verify actual Canvas-post FPS >= 8 and changing compositor screenshot pixels, besides the unmodified native animation thresholds. Keep the bridge bounded, origin/page scoped and cancellation safe. It must not be present in release DEX.

Visual screenshots and accessible button names are insufficient evidence of usable UI. Run scripts/test-native-layout.mjs before any new delivery. Audit actual TextView layout bounds/ellipsis, equal toolbar cell width/height, overlap, and touch height. The negative control must reject the shipped fixed-height Chinese label clipping. Cover narrow portrait, the supplied Xiaomi screenshot ratio, large fonts, landscape and fullscreen IME; use actual injected touch events. Inspect all captured screens. Record tested conditions; do not call these checks universal pixel-perfect or Xiaomi physical-device acceptance.
