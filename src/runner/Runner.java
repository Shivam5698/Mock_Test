import com.sun.tools.javac.Main;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.io.PrintStream;
import java.lang.invoke.MethodHandle;
import java.lang.invoke.MethodHandles;
import java.lang.invoke.MethodType;
import java.net.URL;
import java.net.URLClassLoader;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.security.Permission;
import java.util.concurrent.atomic.AtomicBoolean;

public class Runner {
    private static final int OUTPUT_LIMIT = 20_000;
    private static final long TIME_LIMIT_MS = 5_000;

    public static void main(String[] args) {
        if (args.length != 2) {
            throw new IllegalArgumentException("Expected sourceDir and workDir.");
        }

        Path sourceDir = Path.of(args[0]);
        Path workDir = Path.of(args[1]);
        OutputBudget outputBudget = new OutputBudget(OUTPUT_LIMIT);
        BoundedOutputStream capturedOut = new BoundedOutputStream(outputBudget);
        BoundedOutputStream capturedErr = new BoundedOutputStream(outputBudget);
        PrintStream originalOut = System.out;
        PrintStream originalErr = System.err;
        var originalIn = System.in;
        PrintStream output = new PrintStream(capturedOut, true, StandardCharsets.UTF_8);
        PrintStream errorOutput = new PrintStream(capturedErr, true, StandardCharsets.UTF_8);
        String status = "RE";

        try {
            Files.createDirectories(workDir);
            Files.writeString(workDir.resolve("result.txt"), "PENDING\n", StandardCharsets.UTF_8);
            Files.createDirectories(workDir.resolve("out"));
            System.setOut(output);
            System.setErr(errorOutput);
            System.setIn(new FileInputStream(sourceDir.resolve("in.txt").toFile()));

            int compileResult = Main.compile(new String[] {
                "-d",
                workDir.resolve("out").toString(),
                sourceDir.resolve("Main.java").toString()
            });

            if (compileResult != 0) {
                status = "CE";
            } else {
                status = runMain(workDir.resolve("out"));
            }
        } catch (Throwable error) {
            error.printStackTrace(System.err);
            status = "RE";
        } finally {
            System.setIn(originalIn);
            System.setOut(originalOut);
            System.setErr(originalErr);
            output.close();
            errorOutput.close();
            writeResult(
                workDir.resolve("result.txt"),
                workDir.resolve("stderr.txt"),
                status,
                capturedOut.toString(StandardCharsets.UTF_8),
                capturedErr.toString(StandardCharsets.UTF_8)
            );
        }
    }

    private static String runMain(Path outputDir) throws Throwable {
        URL classesUrl = outputDir.toUri().toURL();
        URLClassLoader classLoader = new URLClassLoader(new URL[] { classesUrl }, Runner.class.getClassLoader());
        SecurityManager originalSecurityManager = System.getSecurityManager();
        ExitInterceptingSecurityManager exitGuard =
            new ExitInterceptingSecurityManager(Thread.currentThread());
        try {
            System.setSecurityManager(exitGuard);
        } catch (UnsupportedOperationException | SecurityException error) {
            error.printStackTrace(System.err);
            classLoader.close();
            return "RE";
        }

        AtomicBoolean executionFailed = new AtomicBoolean();
        Thread execution = null;

        try {
            Class<?> mainClass = Class.forName("Main", true, classLoader);
            MethodHandle main = MethodHandles.publicLookup().findStatic(
                mainClass,
                "main",
                MethodType.methodType(void.class, String[].class)
            );

            execution = new Thread(() -> {
                try {
                    main.invoke(new String[0]);
                } catch (ExitTrappedException error) {
                    executionFailed.set(true);
                    System.err.println("System.exit(" + error.status + ") is not allowed.");
                } catch (Throwable error) {
                    executionFailed.set(true);
                    error.printStackTrace(System.err);
                } finally {
                    try {
                        classLoader.close();
                    } catch (IOException error) {
                        error.printStackTrace(System.err);
                    }
                }
            }, "java-main");
            execution.setDaemon(true);
            execution.start();

            try {
                execution.join(TIME_LIMIT_MS);
            } catch (InterruptedException error) {
                Thread.currentThread().interrupt();
                error.printStackTrace(System.err);
                return "RE";
            }

            if (execution.isAlive()) {
                return "TLE";
            }
            return executionFailed.get() || exitGuard.exitRequested ? "RE" : "OK";
        } finally {
            if (execution == null || !execution.isAlive()) {
                classLoader.close();
            }
            if (System.getSecurityManager() == exitGuard) {
                System.setSecurityManager(originalSecurityManager);
            }
        }
    }

    private static void writeResult(
        Path resultPath,
        Path stderrPath,
        String status,
        String output,
        String stderr
    ) {
        try {
            Files.writeString(
                resultPath,
                status + "\n" + output,
                StandardCharsets.UTF_8
            );
            Files.writeString(stderrPath, stderr, StandardCharsets.UTF_8);
        } catch (IOException error) {
            error.printStackTrace(System.err);
        }
    }

    private static final class BoundedOutputStream extends OutputStream {
        private final ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        private final OutputBudget budget;

        private BoundedOutputStream(OutputBudget budget) {
            this.budget = budget;
        }

        @Override
        public synchronized void write(int value) {
            if (budget.take(1) > 0) {
                buffer.write(value);
            }
        }

        @Override
        public synchronized void write(byte[] bytes, int offset, int length) {
            int accepted = budget.take(length);
            if (accepted > 0) {
                buffer.write(bytes, offset, accepted);
            }
        }

        private synchronized String toString(java.nio.charset.Charset charset) {
            return buffer.toString(charset);
        }
    }

    private static final class OutputBudget {
        private int remaining;

        private OutputBudget(int limit) {
            remaining = limit;
        }

        private synchronized int take(int requested) {
            int accepted = Math.min(requested, remaining);
            remaining -= accepted;
            return accepted;
        }
    }

    private static final class ExitInterceptingSecurityManager extends SecurityManager {
        private final Thread owner;
        private volatile boolean exitRequested;

        private ExitInterceptingSecurityManager(Thread owner) {
            this.owner = owner;
        }

        @Override
        public void checkPermission(Permission permission) {
            if (
                permission instanceof RuntimePermission &&
                "setSecurityManager".equals(permission.getName()) &&
                Thread.currentThread() != owner
            ) {
                throw new SecurityException("Changing the security manager is not allowed.");
            }
        }

        @Override
        public void checkExit(int status) {
            exitRequested = true;
            throw new ExitTrappedException(status);
        }
    }

    private static final class ExitTrappedException extends SecurityException {
        private final int status;

        private ExitTrappedException(int status) {
            this.status = status;
        }
    }
}
