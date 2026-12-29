package com.edex.ui;

import android.os.Bundle;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override public void onCreate(Bundle state) {
        registerPlugin(TermuxPlugin.class);
        super.onCreate(state);
    }
}
