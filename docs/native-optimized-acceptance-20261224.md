# Native optimized acceptance — 2026-12-24

Release is blocked. These are scoped emulator results, not physical Xiaomi acceptance or a delivery certificate.

## Build separation

The native `client` release now enables R8 optimization, shrinking and obfuscation, with explicit WebRTC JNI/name lookup keep rules. A non-debuggable benchmark variant uses the same optimizer, but retains target/test ABI for cross-APK instrumentation. Only debug and benchmark enable owned fixture factories and loopback transport; release constants disable them. The benchmark alone is shell-profileable and includes the owned media fixture Activity. The release manifest inspection confirms `AgentActivity` as launcher, no debug/profileable fixture Activity and cleartext disabled.

Compose dependencies were updated together through BOM 2026.09.00, compatible with the installed compile SDK. A newer BOM requiring a different minor SDK was rejected rather than suppressing dependency requirements. The phone-agent library has a matching benchmark variant so a non-debuggable test can exercise its real harness with an explicit model protocol fixture; this is not evidence of a live provider account request.

## Completed checks

- Non-debuggable optimized native build and instrumentation build succeeded. Debug client and instrumentation builds also succeeded. Full release lint initially rejected a composition-time StateFlow read; the initial state is now captured with `remember(stream)`, and full release lint passes without suppressing the error.
- Actual measured glyph/touch gallery passed five profiles × 19 screens: compact, font size 2, supplied Xiaomi ratio, landscape and landscape with larger font. Contact sheets were visually inspected. The final repeat used lazy-list scroll-to-node placement even for prefetched semantics: the earlier existence-based driver could select an unplaced pagination button in large-font landscape. The final five-profile repeat passed and all five current contact sheets were inspected. The gallery is a finite set; media/files/system picker states require their separate tests.
- Added an adaptive vector launcher icon and explicit Android data-extraction exclusions for pairing and model state.
- Fixed settings address saving to add/select independent immutable computer records instead of calling the fixed transport retarget API. A physical UI regression saved A, switched to B, returned to A, verified no duplicate record and preserved A drafts/pending receipts; the registry isolation/corruption regressions also passed (three tests). Local task and permission labels are now user-facing Chinese text; prototype jargon was removed from connection settings.
- Actual isolated desktop interaction and structured remote task UI tests passed.
- Phone-local task approval, real local file write and incremental history interaction passed, using a model protocol fixture and no workstation model credential.
- Phone file import, preview and duplicate-import isolation passed.
- Workstation text/image/PDF preview, damaged file handling, actual Android document-provider export and cancellation passed both fixture and real authenticated production gateway/filesystem runs. Missing directory cleared stale records and oversized text was rejected.
- Fully shrunk release APK assembled successfully (about 193 MiB, real offline fonts/native components). A privately signed fully shrunk candidate passed fresh startup, unpaired phone navigation, GLM configuration and missing-key validation, local files, settings, pairing entry and cold restart with the WebView provider disabled on a separate disposable emulator. That candidate predates the latest header spacing changes; this is scoped startup evidence, not final online delivery acceptance.

The latest optimized build also passed all 11 phone-only protocol/harness tests and actual target-process force-stop recovery. Encrypted provider configuration, history and unsent draft survived; the interrupted task did not replay.

## Performance remains blocked

The runner now assigns a unique run ID, rejects stale evidence, records chronological stage durations and asserts zero dropped FrameMetrics callbacks. It records the actual HWUI pipeline and any emulator override. Thresholds remain P95 ≤16.7 ms, P99 ≤33.3 ms and >33.3 ms ≤1% for the entire eight physical sheet cycles over continuously changing video.

Owned hardware-GPU emulator: Android 36, 1080×2220, density 440, RTX 3060; owned desktop target :98. Windows and Linux VMs were paused for timing runs. Neither the user's desktop nor phone was used.

- Standard OpenGL, toolbar composition isolation/atomic panel update: P95 18.056111 ms, P99 21.891539 ms, >33.3 ms 0%, dropped callbacks 0. Fails P95.
- Same build, diagnostic Vulkan override: P95 10.408983 ms, P99 16.869454 ms, >33.3 ms 0%, dropped callbacks 0. This establishes a pipeline difference, not a product fix; the override was cleared.
- Removing toolbar opacity animation failed the strict gates and was reverted. Original slide/fade behavior remains.
- Viewport-sized video surface, standard OpenGL: P95 17.061323 ms, P99 24.125086 ms, >33.3 ms 0.938086%, dropped callbacks 0. Still fails P95. Functional actual touch, quality presets and same-lease transport switching passed in this run.

- Modulating toolbar alpha to avoid an intermediate layer regressed the standard OpenGL run: P95 20.660513 ms, P99 33.8327 ms, >33.3 ms 1.298701%, dropped callbacks 0. The experiment was reverted.

Raw evidence and screenshots stay private under `.state/`; they are not committed. No release APK is published. Full final-client regression, true embedded-network private HTTPS/DERP acceptance, sustained load, final matching signed online release without WebView, exact-commit CI and desktop update/rollback remain required.
