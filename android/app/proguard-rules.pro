# Keep Capacitor local plugins & Credential Manager reflection classes under R8 minification
-keep class in.zenemoo.app.GoogleNativeAuthPlugin { *; }
-keepattributes *Annotation*
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keepclassmembers class * {
    @com.getcapacitor.PluginMethod <methods>;
}
-keep class androidx.credentials.** { *; }
-keep class com.google.android.libraries.identity.googleid.** { *; }
