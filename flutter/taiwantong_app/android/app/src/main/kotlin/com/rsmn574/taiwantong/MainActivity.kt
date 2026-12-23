package com.rsmn574.taiwantong

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        // Android 13 起要先取得通知權限，導航中的常駐通知才看得到（沒有權限時導航仍會執行）
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, "taiwantong/platform").setMethodCallHandler { call, result ->
            if (call.method != "requestNotifications") return@setMethodCallHandler result.notImplemented()
            if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS), 7101)
            }
            result.success(null)
        }
    }
}
