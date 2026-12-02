package app.familyhealth.android

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.material3.Surface
import androidx.compose.ui.Modifier
import app.familyhealth.android.ui.AppRoot
import app.familyhealth.android.ui.FamilyHealthTheme

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        enableEdgeToEdge()
        val container = (application as FamilyHealthApplication).container
        setContent {
            FamilyHealthTheme {
                Surface(modifier = Modifier.fillMaxSize()) {
                    AppRoot(container = container)
                }
            }
        }
    }
}
