# R8 rules for an app that uses the server (Netty 4.1, netty-codec-http and what it brings). The Android app
# includes this folder; these rules travel with the library. Not run here: the app's build must check them.

# Netty looks at each handler class by reflection: which methods it overrides, by name, and which of them are
# annotated @Skip (ChannelHandlerMask). Without the annotations every handler method is called, which is slower
# but still correct; without the names the handler would stop receiving its events.
-keepattributes RuntimeVisibleAnnotations
-keep @interface io.netty.channel.ChannelHandlerMask$Skip

# The base classes of the handlers keep their method names and annotations, as the reflection above reads them.
-keep class io.netty.channel.ChannelHandlerAdapter { *; }
-keep class io.netty.channel.ChannelInboundHandlerAdapter { *; }
-keep class io.netty.channel.ChannelOutboundHandlerAdapter { *; }
-keep class io.netty.channel.ChannelDuplexHandler { *; }
-keep class io.netty.channel.SimpleChannelInboundHandler { *; }
-keep class io.netty.channel.ChannelInitializer { *; }

# The handlers of the app's server are looked up the same way, so their methods keep their names.
-keep class * extends io.netty.channel.ChannelHandler { *; }

# Optional parts of Netty that are not on Android: Netty checks for them with Class.forName and works without them.
-dontwarn com.aayushatharva.brotli4j.**
-dontwarn com.github.luben.zstd.**
-dontwarn com.jcraft.jzlib.**
-dontwarn com.ning.compress.**
-dontwarn io.netty.internal.tcnative.**
-dontwarn lzma.sdk.**
-dontwarn net.jpountz.**
-dontwarn org.bouncycastle.**
-dontwarn org.conscrypt.**
-dontwarn org.eclipse.jetty.npn.**
-dontwarn org.jboss.marshalling.**
-dontwarn reactor.blockhound.**

# JDK classes that Netty reads for its channel ids and memory checks; Android has some of them only from newer APIs.
-dontwarn java.lang.ProcessHandle
-dontwarn java.lang.management.**
-dontwarn jdk.internal.misc.**
-dontwarn java.lang.BaseVirtualThread

# Netty can run without sun.misc.Unsafe (io.netty.noUnsafe); the classes that refer to it are still present.
-dontwarn sun.misc.**
-dontwarn sun.nio.ch.**
