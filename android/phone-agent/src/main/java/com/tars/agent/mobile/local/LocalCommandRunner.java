package com.tars.agent.mobile.local;

import org.json.JSONObject;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicReference;

/** Bounded command output and a startup gate: no command runs before cancellation can find its PID. */
final class LocalCommandRunner {
    static final int OUTPUT_LIMIT = 200000;

    static JSONObject execute(File workspace, String command, LocalAgentEngine.Run run) throws Exception {
        if (command.isEmpty() || command.length() > 10000) throw new IOException("命令为空或过长");
        final Process process;
        synchronized (run.monitor) {
            if (run.stopped) throw new IOException("已停止");
            process = new ProcessBuilder("/system/bin/sh", "-c",
                "echo $$\nIFS= read -r tars_agent_start || exit 125\n" + command)
                .directory(workspace).redirectErrorStream(true).start();
            run.process = process;
        }
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        AtomicReference<Exception> failure = new AtomicReference<>();
        InputStream input = process.getInputStream();
        Thread reader = null;
        try {
            StringBuilder pidLine = new StringBuilder();
            int value;
            while ((value = input.read()) != '\n') {
                if (value < '0' || value > '9' || pidLine.length() >= 10)
                    throw new IOException("无法确认本地命令进程");
                pidLine.append((char)value);
            }
            int pid = Integer.parseInt(pidLine.toString());
            if (pid <= 0) throw new IOException("本地命令进程无效");
            LocalAgentEngine.processIds.put(process, pid);
            synchronized (run.monitor) {
                if (run.stopped) throw new IOException("已停止");
                process.getOutputStream().write('\n');
                process.getOutputStream().flush();
                process.getOutputStream().close();
            }
            reader = new Thread(() -> {
                try {
                    byte[] buffer = new byte[8192];
                    int count;
                    while ((count = input.read(buffer)) != -1) {
                        if (output.size() + count > OUTPUT_LIMIT)
                            throw new IOException("本地命令输出超过200KB，进程已停止；请缩小输出范围");
                        output.write(buffer, 0, count);
                    }
                } catch (Exception error) {
                    failure.compareAndSet(null, error);
                    LocalAgentEngine.terminate(process);
                }
            }, "phone-command-output");
            reader.start();
            long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(120);
            while (process.isAlive() && !run.stopped && failure.get() == null && System.nanoTime() < deadline)
                process.waitFor(100, TimeUnit.MILLISECONDS);
            boolean timedOut = process.isAlive() && System.nanoTime() >= deadline;
            if (process.isAlive()) LocalAgentEngine.terminate(process);
            process.waitFor(2, TimeUnit.SECONDS);
            reader.join(2000);
            if (run.stopped) throw new IOException("已停止");
            if (timedOut) throw new IOException("本地命令超时，进程已停止");
            if (failure.get() != null) throw failure.get();
            if (reader.isAlive() || process.isAlive())
                throw new IOException("本地命令未完整结束，已停止读取；请查看文件结果");
            return new JSONObject().put("output", new String(output.toByteArray(), StandardCharsets.UTF_8))
                .put("code", process.exitValue());
        } finally {
            if (process.isAlive()) LocalAgentEngine.terminate(process);
            input.close();
            if (reader != null) reader.join(2000);
            LocalAgentEngine.processIds.remove(process);
            synchronized (run.monitor) { if (run.process == process) run.process = null; }
        }
    }
}
