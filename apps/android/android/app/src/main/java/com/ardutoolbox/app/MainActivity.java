package com.ardutoolbox.app;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(NativeSocketsPlugin.class);
        registerPlugin(NativeUsbPlugin.class);
        super.onCreate(savedInstanceState);
    }
}
