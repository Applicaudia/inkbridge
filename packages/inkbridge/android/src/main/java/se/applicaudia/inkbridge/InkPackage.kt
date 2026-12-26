package se.applicaudia.inkbridge

import com.facebook.react.ReactPackage
import com.facebook.react.bridge.NativeModule
import com.facebook.react.bridge.ReactApplicationContext
import com.facebook.react.uimanager.ViewManager

/**
 * Package registering the wet-ink native view (InkGlfbrViewManager).
 * Discovered by react-native autolinking; consumers never register it
 * manually.
 */
class InkPackage : ReactPackage {

    override fun createNativeModules(reactContext: ReactApplicationContext): List<NativeModule> =
        emptyList()

    override fun createViewManagers(reactContext: ReactApplicationContext): List<ViewManager<*, *>> =
        listOf(InkGlfbrViewManager())
}
