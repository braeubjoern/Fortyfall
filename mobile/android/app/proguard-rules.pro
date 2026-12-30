# Add project specific ProGuard rules here.
# You can control the set of applied configuration files using the
# proguardFiles setting in build.gradle.
#
# For more details, see
#   http://developer.android.com/guide/developing/tools/proguard.html

# If your project uses WebView with JS, uncomment the following
# and specify the fully qualified class name to the JavaScript interface
# class:
#-keepclassmembers class fqcn.of.javascript.interface.for.webview {
#   public *;
#}

# Uncomment this to preserve the line number information for
# debugging stack traces.
#-keepattributes SourceFile,LineNumberTable

# If you keep the line number information, uncomment this to
# hide the original source file name.
#-renamesourcefileattribute SourceFile

# Netty's optional integrations (protobuf codec, slf4j and log4j logging) are referenced by its classes but not in the
# app. The LAN library's consumer-rules.pro does not list them yet, so the app does (see mobile/README.md).
-dontwarn com.google.protobuf.**
-dontwarn org.apache.log4j.**
-dontwarn org.apache.logging.log4j.**
-dontwarn org.slf4j.**

# Netty finds some of its methods by name (for example the leak-aware buffer of the allocator): R8 must keep the
# names of its members, or the server fails when it starts. The library's consumer-rules.pro does not say so yet.
-keepclassmembernames class io.netty.** { *; }

# Netty checks @Sharable at run time, also on the anonymous child handler of the LAN server (inherited from its
# ChannelInitializer): the annotation type and the annotated classes keep their names and annotations.
-keep @interface io.netty.channel.ChannelHandler$Sharable
-keep @io.netty.channel.ChannelHandler$Sharable class * { *; }
-keep class io.netty.channel.ChannelInitializer { *; }
