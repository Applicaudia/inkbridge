# inkbridge consumer proguard rules.
#
# The GLFBR wet-ink stack is reached through RN's ViewManager reflection:
# the manager is looked up by name, props are invoked reflectively via
# @ReactProp, and event emitters dispatch through RCTEventEmitter receiveEvent
# keyed by the event-name constants. Without these keeps, a minified release
# build strips the manager and silently drops every stroke-end event.

-keep class se.applicaudia.inkbridge.InkPackage { *; }
-keep class se.applicaudia.inkbridge.InkGlfbrViewManager { *; }
-keep class se.applicaudia.inkbridge.InkGlfbrView { *; }
-keep class se.applicaudia.inkbridge.InkLineRenderer { *; }

-keepclassmembers class se.applicaudia.inkbridge.InkGlfbrViewManager {
    @com.facebook.react.uimanager.annotations.ReactProp *;
    @com.facebook.react.uimanager.annotations.ReactPropGroup *;
}

# Event emitters: keep the emit path and the event-name constants so
# registration names survive obfuscation.
-keepclassmembers class se.applicaudia.inkbridge.InkGlfbrView {
    private void emitEvent(...);
    private void emitStrokeEnd(...);
    private void emitInitResult(...);
}
