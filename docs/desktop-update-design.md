# Managed Windows update transaction

Status: implementation under owned-VM acceptance; not a release approval.

The updater is run elevated from outside the installation being replaced. Its package must come from a trusted release source; the supplied SHA-256 is an integrity check, not a replacement for publisher authentication. Persistent user state and Codex history remain outside the installation. The target and its parent must be protected Program Files paths with no unprivileged write grants or reparse points.

The updater copies the archive into its protected staging directory before checking its hash. It extracts from that exact snapshot, rejecting rooted paths, traversal, streams/control characters, duplicate files, oversized extraction and incomplete application packages before stopping services. It never extracts arbitrary archive paths directly into the live installation.

After validation it unregisters the existing services and reaps the exact installed process trees, including wrappers left behind by older failed installers. The original installation moves to a unique sibling backup; the staged application moves into the original path. The new service installer must report authenticated workstation and network readiness and preserve the pairing identity hash before the backup is removed.

On failure, the updater stops any partially installed services, reaps only processes from the exact installation, removes the failed application with a bounded wait for Windows executable locks, moves the original backup into place and reinstalls its services. A rollback is successful only after authenticated readiness and identity preservation. If recovery itself fails, the backup and staging are retained and the error names their location. It does not retry an update indefinitely or remove the user state directory.

An actual injected readiness failure exposed a missing cleanup path in the earlier installer: it unregistered the task without stopping its VBS wrapper. Both the installer failure path and updater cleanup were corrected. The exact owned-VM result is recorded in the managed-service acceptance report after the regression completes. A passing transaction test is not evidence of publisher signing, interrupted-power recovery or all Windows versions.

The owned regression script is restricted to the disposable `TARS-ACCEPTANCE` guest and requires an explicit environment guard. It checks incorrect archive hashes, traversal and incomplete archives, injected installation failure/rollback, a successful replacement, authenticated health and preserved identity. Production release packaging and UI invocation remain separate acceptance requirements.
