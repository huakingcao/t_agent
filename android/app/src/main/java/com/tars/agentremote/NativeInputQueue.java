package com.tars.agentremote;

import java.util.ArrayDeque;
import java.util.function.Consumer;

/** Keeps button/key edges in order; only adjacent pointer moves can replace one another. */
final class NativeInputQueue implements AutoCloseable {
  private static final class Event {
    final Runnable action;
    final boolean move;

    Event(Runnable action, boolean move) {
      this.action = action;
      this.move = move;
    }
  }

  private final ArrayDeque<Event> queue = new ArrayDeque<>();
  private final Consumer<String> failure;
  private final Thread thread;
  private boolean closed;

  NativeInputQueue(Consumer<String> failure) {
    this.failure = failure;
    thread = new Thread(this::run, "tars-native-input");
    thread.start();
  }

  void enqueue(Runnable action, boolean move) {
    boolean overloaded = false;
    synchronized (queue) {
      if (closed) return;
      if (move && !queue.isEmpty() && queue.peekLast().move) queue.removeLast();
      if (queue.size() >= 64) {
        closed = true;
        queue.clear();
        overloaded = true;
      } else queue.addLast(new Event(action, move));
      queue.notifyAll();
    }
    if (overloaded) failure.accept("输入积压，已断开桌面；请重新连接");
  }

  private void run() {
    try {
      for (; ; ) {
        Event event;
        synchronized (queue) {
          while (queue.isEmpty() && !closed) queue.wait();
          if (closed) return;
          event = queue.removeFirst();
        }
        event.action.run();
      }
    } catch (InterruptedException ignored) {
      Thread.currentThread().interrupt();
    } catch (RuntimeException error) {
      close();
      failure.accept("桌面输入中断，请重新连接");
    }
  }

  @Override
  public void close() {
    synchronized (queue) {
      closed = true;
      queue.clear();
      queue.notifyAll();
    }
    thread.interrupt();
  }
}
