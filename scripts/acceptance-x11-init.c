/* Optional Linux emulator harness only; never preload this into the product. */
#include <X11/Xlib.h>
#include <stdio.h>
#include <unistd.h>

/* Initialize Xlib locking before the emulator's parallel EGL/XCB clients start. */
__attribute__((constructor)) static void initialize_xlib_threads(void) {
    if (!XInitThreads()) {
        fputs("Owned emulator Xlib thread initialization failed\n", stderr);
        _exit(125);
    }
}
