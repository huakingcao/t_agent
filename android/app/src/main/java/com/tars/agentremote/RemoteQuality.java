package com.tars.agentremote;

/** Hysteresis uses receive time after the first update byte; static desktop wait is excluded. */
final class RemoteQuality {
  static final String[] NAMES = {"自动", "清晰", "均衡", "省流"};
  volatile int choice;
  private int active = 2, slow, fast;
  private double receiveMs;

  synchronized void choose(int value) {
    if (value < 0 || value > 3) throw new IllegalArgumentException();
    choice = value;
    active = value == 0 ? 2 : value;
    slow = fast = 0;
    receiveMs = 0;
  }

  synchronized int active() {
    return active;
  }

  synchronized boolean sample(long bytes, long millis) {
    if (choice != 0 || bytes < 4096) return false;
    receiveMs = receiveMs == 0 ? millis : receiveMs * .7 + millis * .3;
    if (receiveMs > 240) {
      slow++;
      fast = 0;
    } else if (receiveMs < 65) {
      fast++;
      slow = 0;
    } else {
      slow = fast = 0;
    }
    int before = active;
    if (slow >= 3 && active < 3) {
      active++;
      slow = fast = 0;
    } else if (fast >= 20 && active > 1) {
      active--;
      slow = fast = 0;
    }
    return before != active;
  }

  synchronized int bpp() {
    return choice == 1 ? 32 : 16; // keep automatic sessions on one wire format
  }

  synchronized int interval() {
    return active == 1 ? 33 : active == 2 ? 50 : 125;
  }

  synchronized int compression() {
    return active == 1 ? 2 : active == 2 ? 6 : 9;
  }

  synchronized String status() {
    return (choice == 0 ? "自动 · " : "") + NAMES[active] + " · " + bpp() + " 位";
  }
}
