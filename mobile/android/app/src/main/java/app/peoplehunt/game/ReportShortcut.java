package app.peoplehunt.game;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;

public class ReportShortcut extends Activity {
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        // First a normal start: Android repeats the first intent when the person comes back later from Recents.
        startActivity(getPackageManager().getLaunchIntentForPackage(getPackageName()));
        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse("publik-report://open"), this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        finish();
    }
}
