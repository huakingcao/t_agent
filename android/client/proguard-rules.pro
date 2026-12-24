# WebRTC resolves codec, JNI callbacks and network monitor types by their Java names.
-keep class org.webrtc.** { *; }
-dontwarn java.lang.invoke.StringConcatFactory
