# Keep crash line numbers without leaking original source file names.
-keepattributes SourceFile,LineNumberTable
-renamesourcefileattribute SourceFile
-keepattributes *Annotation*
-keepattributes Signature
-keepattributes InnerClasses
-keepattributes EnclosingMethod
-keepattributes Exceptions
-keepattributes JavascriptInterface

# Capacitor bridge, plugins, and generated config.
-keep class com.getcapacitor.** { *; }
-keep class com.capacitorjs.** { *; }
-keep @com.getcapacitor.annotation.CapacitorPlugin class * { *; }
-keepclassmembers class * {
    @com.getcapacitor.annotation.CapacitorPlugin *;
    @com.getcapacitor.PluginMethod *;
    @com.getcapacitor.annotation.Permission *;
    @com.getcapacitor.annotation.PermissionCallback *;
    @com.getcapacitor.annotation.ActivityCallback *;
}
-keep public class * extends com.getcapacitor.Plugin { *; }

# App entry point and WebView JavaScript bridges.
-keep class com.tesarsoft.smym.christiangames.** { *; }
-keepclassmembers class * {
    @android.webkit.JavascriptInterface <methods>;
}
-keepclassmembers class * extends android.webkit.WebViewClient {
    public *;
}
-keepclassmembers class * extends android.webkit.WebChromeClient {
    public *;
}

# Installed Capacitor community plugins.
-keep class com.capawesome.** { *; }
-keep class us.mediagrid.capacitorjs.plugins.nativeaudio.** { *; }

# Firebase / Google Play services used by push notifications.
-keep class com.google.firebase.** { *; }
-keep class com.google.android.gms.** { *; }
-dontwarn com.google.firebase.**
-dontwarn com.google.android.gms.**

# Media3 / ExoPlayer used by background Bible-in-a-Year audio.
-keep class androidx.media3.** { *; }
-dontwarn androidx.media3.**

# AndroidX / splash / webkit used by the Capacitor shell.
-keep class androidx.core.splashscreen.** { *; }
-keep class androidx.webkit.** { *; }
