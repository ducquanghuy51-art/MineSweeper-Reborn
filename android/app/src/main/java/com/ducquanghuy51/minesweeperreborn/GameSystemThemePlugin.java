package com.ducquanghuy51.minesweeperreborn;

import android.graphics.Color;
import android.os.Build;
import android.view.Window;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "GameSystemTheme")
public class GameSystemThemePlugin extends Plugin {
    @PluginMethod
    public void apply(PluginCall call) {
        boolean dark = call.getBoolean("dark", true);
        getActivity().runOnUiThread(() -> {
            Window window = getActivity().getWindow();
            int color = dark ? Color.rgb(11, 17, 32) : Color.rgb(241, 245, 249);
            window.setStatusBarColor(color);
            window.setNavigationBarColor(color);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                window.setStatusBarContrastEnforced(false);
                window.setNavigationBarContrastEnforced(false);
            }
            WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(window, window.getDecorView());
            bars.setAppearanceLightStatusBars(!dark);
            bars.setAppearanceLightNavigationBars(!dark);
            call.resolve();
        });
    }
}
