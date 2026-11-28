package com.orsted.overlay

import android.content.Intent
import android.content.SharedPreferences
import android.os.Bundle
import android.animation.ValueAnimator
import android.os.Build
import android.view.View
import android.view.animation.DecelerateInterpolator
import androidx.appcompat.app.AppCompatActivity
import androidx.cardview.widget.CardView
import com.google.android.material.switchmaterial.SwitchMaterial

class SitePickerActivity : AppCompatActivity() {

    companion object {
        const val PREFS_NAME = "orsted_prefs"
        const val KEY_DESKTOP = "desktop_mode"
        const val KEY_START_URL = "start_url"
    }

    private lateinit var sharedPrefs: SharedPreferences

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_picker)

        sharedPrefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE)

        val chessComCard = findViewById<CardView>(R.id.chessComCard)
        val lichessCard = findViewById<CardView>(R.id.lichessCard)
        val desktopModeSwitch = findViewById<SwitchMaterial>(R.id.desktopModeSwitch)

        val currentDesktop = sharedPrefs.getBoolean(KEY_DESKTOP, false)
        desktopModeSwitch.isChecked = currentDesktop

        // Respect the system animator setting; stagger only on first creation.
        if (savedInstanceState == null &&
            (Build.VERSION.SDK_INT < 26 || ValueAnimator.areAnimatorsEnabled())) {
            listOf<View>(findViewById(R.id.brandMark), findViewById(R.id.pickerTitle),
                findViewById(R.id.pickerSubtitle), chessComCard, lichessCard,
                desktopModeSwitch).forEachIndexed { index, view ->
                view.alpha = 0f
                view.translationY = 20f * resources.displayMetrics.density
                view.animate().alpha(1f).translationY(0f)
                    .setStartDelay(index * 65L).setDuration(450L)
                    .setInterpolator(DecelerateInterpolator()).start()
            }
        }

        chessComCard.setOnClickListener {
            saveSelection("chess.com", desktopModeSwitch.isChecked)
        }

        lichessCard.setOnClickListener {
            saveSelection("lichess.org", desktopModeSwitch.isChecked)
        }

        desktopModeSwitch.setOnCheckedChangeListener { _, isChecked ->
            sharedPrefs.edit().putBoolean(KEY_DESKTOP, isChecked).apply()
        }
    }

    private fun saveSelection(site: String, isDesktop: Boolean) {
        val startUrl = if (site == "chess.com") {
            "https://www.chess.com"
        } else {
            "https://lichess.org"
        }

        sharedPrefs.edit().apply {
            putString("selected_site", site)
            putBoolean(KEY_DESKTOP, isDesktop)
            putString(KEY_START_URL, startUrl)
            apply()
        }

        val intent = Intent(this, MainActivity::class.java).apply {
            putExtra("site", site)
            putExtra(KEY_DESKTOP, isDesktop)
            putExtra(KEY_START_URL, startUrl)
        }
        startActivity(intent)
        finish()
    }
}
