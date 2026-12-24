# This JDK compiler-only enum is referenced solely by Error Prone annotation metadata.
-dontwarn javax.lang.model.element.Modifier
# JUnit/AndroidJUnitRunner discovers tests by class name and annotations.
-keep class com.tars.agent.mobile.**Test { *; }
-keep class androidx.test.** { *; }
