# The acceptance runner directly links shared target libraries. Preserve this ABI,
# while retaining the same R8 bytecode optimizer used by the production variant.
-dontshrink
-dontobfuscate
# The unshrunk WebRTC AAR retains this unused generator placeholder. WebRTC's
# actual JNI entry points remain kept by the production rules and are exercised.
-dontwarn org.jni_zero.JniZeroJni

-keep,allowoptimization class com.tars.agent.** { *; }
