package local.guazheng.notes;

import com.getcapacitor.BridgeActivity;
import android.os.Bundle;
import android.content.pm.ActivityInfo;
import android.graphics.Color;
import android.util.DisplayMetrics;
import android.view.Gravity;
import android.view.View;
import android.view.ViewGroup;
import android.widget.FrameLayout;
import android.widget.LinearLayout;
import android.widget.TextView;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle state) {
        registerPlugin(OfflineFiles.class);
        super.onCreate(state);
        if (BuildConfig.TOUCH_SAFE) installTouchSafeLayout();
    }

    private void installTouchSafeLayout() {
        setRequestedOrientation(ActivityInfo.SCREEN_ORIENTATION_PORTRAIT);
        FrameLayout content = findViewById(android.R.id.content);
        LinearLayout layout = new LinearLayout(this);
        layout.setOrientation(LinearLayout.VERTICAL);
        layout.setBackgroundColor(Color.BLACK);
        TextView banner = new TextView(this);
        banner.setText("寡頭集體主義的理論與實踐");
        banner.setTextColor(Color.rgb(150, 150, 150));
        banner.setTextSize(18);
        banner.setGravity(Gravity.CENTER);
        banner.setImportantForAccessibility(View.IMPORTANT_FOR_ACCESSIBILITY_NO);
        int padding = Math.round(16 * getResources().getDisplayMetrics().density);
        banner.setPadding(padding, 0, padding, 0);
        FrameLayout workspace = new FrameLayout(this);
        while (content.getChildCount() > 0) {
            View child = content.getChildAt(0);
            content.removeView(child);
            workspace.addView(child, new FrameLayout.LayoutParams(
                ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        }
        layout.addView(banner, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0));
        layout.addView(workspace, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        content.addView(layout, new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));
        // Use the physical screen height, so showing the keyboard cannot shrink the reserved area.
        content.getViewTreeObserver().addOnGlobalLayoutListener(() -> {
            DisplayMetrics screen = new DisplayMetrics();
            getWindowManager().getDefaultDisplay().getRealMetrics(screen);
            int[] origin = new int[2];
            content.getLocationOnScreen(origin);
            int height = Math.max(0, Math.round(screen.heightPixels * 0.27f) - origin[1]);
            ViewGroup.LayoutParams params = banner.getLayoutParams();
            if (params.height != height) {
                params.height = height;
                banner.setLayoutParams(params);
            }
        });
    }
}
