package com.ducquanghuy51.minesweeperreborn;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(GameSystemThemePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
