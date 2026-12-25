package main

import (
	"path/filepath"
	"tailscale.com/paths"
	"testing"
)

// Exercise the actual daemon's option derivation: a renamed Windows state
// file must retain a writable certificate root, with explicit roots unchanged.
func TestTarsAgentStateRoot(t *testing.T) {
	beforeState, beforeDir := args.statepath, args.statedir
	defer func() { args.statepath, args.statedir = beforeState, beforeDir }()
	args.statepath = paths.DefaultTailscaledStateFile()
	args.statedir = ""
	expected := filepath.Dir(args.statepath)
	if filepath.Base(expected) != "TarsAgent" {
		t.Fatalf("wrong product state: %q", args.statepath)
	}
	if got := ipnServerOpts().VarRoot; got != expected {
		t.Fatalf("certificate root %q, want %q", got, expected)
	}
	args.statedir = filepath.Join(t.TempDir(), "explicit-root")
	if got := ipnServerOpts().VarRoot; got != args.statedir {
		t.Fatalf("explicit root changed: %q", got)
	}
	args.statedir = ""
	args.statepath = filepath.Join(t.TempDir(), "foreign", "state.conf")
	if got := ipnServerOpts().VarRoot; got != "" {
		t.Fatalf("foreign root inferred: %q", got)
	}
}
