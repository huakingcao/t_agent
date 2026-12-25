# WebRTC resolves codec, JNI callbacks and network monitor types by their Java names.
-keep class org.webrtc.** { *; }
# JNI_OnLoad resolves this bridge by class and method name before WebRTC starts.
# These calls are absent from the Java call graph, so the release shrinker must retain them.
-keep class org.jni_zero.CommonApis { *; }
-keep class org.jni_zero.JniZero {
    private static java.lang.Object[] init();
    private static void crashIfMultiplexingMisaligned(long, long);
}
-dontwarn java.lang.invoke.StringConcatFactory
