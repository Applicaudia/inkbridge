package se.applicaudia.inkbridge

import com.facebook.react.uimanager.SimpleViewManager
import com.facebook.react.uimanager.ThemedReactContext
import com.facebook.react.uimanager.annotations.ReactProp

/**
 * Classic ViewManager for InkGlfbrView (interop
 * under the new architecture). Props:
 * colorInt (packed 0xAARRGGBB signed Int32 - the JS side packs with `| 0`;
 * an unsigned pack saturates to Integer.MAX_VALUE on the Java narrowing
 * cast and paints white), strokeWidthDp (view points; the JS side derives
 * it as stroke size x fit scale so live and committed widths agree),
 * clearToken (bump to wipe the retained stroke). Events: onStrokeEnd (raw
 * px points + activating toolType + canceled), onInitResult (explicit
 * ok=true/false).
 */
class InkGlfbrViewManager : SimpleViewManager<InkGlfbrView>() {

    override fun getName(): String = VIEW_NAME

    override fun createViewInstance(reactContext: ThemedReactContext): InkGlfbrView =
        InkGlfbrView(reactContext)

    @ReactProp(name = PROP_COLOR_INT, customType = CUSTOM_TYPE_INT)
    fun setColorInt(view: InkGlfbrView, colorInt: Int) {
        view.setColorInt(colorInt)
    }

    @ReactProp(name = PROP_STROKE_WIDTH_DP)
    fun setStrokeWidthDp(view: InkGlfbrView, strokeWidthDp: Float) {
        view.setStrokeWidthDp(strokeWidthDp)
    }

    @ReactProp(name = PROP_CLEAR_TOKEN)
    fun setClearToken(view: InkGlfbrView, clearToken: Int) {
        view.clearRetainedStroke()
    }

    override fun getExportedCustomDirectEventTypeConstants(): MutableMap<String, Any> =
        mutableMapOf(
            EVENT_STROKE_END to mapOf(REGISTRATION_NAME to EVENT_STROKE_END),
            EVENT_INIT_RESULT to mapOf(REGISTRATION_NAME to EVENT_INIT_RESULT),
        )

    private companion object {
        const val VIEW_NAME = "InkGlfbrView"
        const val PROP_COLOR_INT = "colorInt"
        const val PROP_STROKE_WIDTH_DP = "strokeWidthDp"
        const val PROP_CLEAR_TOKEN = "clearToken"
        const val CUSTOM_TYPE_INT = "Int"
        const val EVENT_STROKE_END = "onStrokeEnd"
        const val EVENT_INIT_RESULT = "onInitResult"
        const val REGISTRATION_NAME = "registrationName"
    }
}
