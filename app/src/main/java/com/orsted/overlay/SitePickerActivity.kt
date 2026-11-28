package com.orsted.overlay

import android.animation.ObjectAnimator
import android.content.ActivityNotFoundException
import android.content.res.ColorStateList
import android.graphics.Color
import android.graphics.drawable.GradientDrawable
import android.net.Uri
import android.provider.Settings
import android.view.ViewGroup
import android.view.animation.LinearInterpolator
import android.widget.TextView
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import com.google.android.material.button.MaterialButton
import com.google.android.material.card.MaterialCardView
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

    private val ambientAnimators = mutableListOf<ObjectAnimator>()
    private data class HomeTheme(val name: String, val accent: String, val bg: String,
                                 val surface: String, val text: String, val muted: String)
    private val homeThemes = listOf(
        HomeTheme("Midnight", "#A3CC77", "#141518", "#22252B", "#F3F6FA", "#B0B8C3"),
        HomeTheme("Emerald", "#2ECC71", "#0D1C19", "#152B25", "#FFFFFF", "#A8BCB3"),
        HomeTheme("Crimson", "#FF8275", "#230F14", "#371D24", "#FFFFFF", "#D6B2BA"),
        HomeTheme("Cyberpunk", "#00E5FF", "#090E18", "#172335", "#FFFFFF", "#ACBED5"),
        HomeTheme("Aurora", "#2DD4BF", "#0B1F1C", "#163831", "#FFFFFF", "#A6CCC5"),
        HomeTheme("Sunset", "#FF997A", "#281510", "#3C251E", "#FFFFFF", "#D6B9A9"),
        HomeTheme("Light", "#176EA8", "#F5F6FA", "#FFFFFF", "#152331", "#4C6070")
    )

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContentView(R.layout.activity_picker)

        sharedPrefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE)

        val chessComCard = findViewById<CardView>(R.id.chessComCard)
        val lichessCard = findViewById<CardView>(R.id.lichessCard)
        val desktopModeSwitch = findViewById<SwitchMaterial>(R.id.desktopModeSwitch)

        applyHomeTheme(sharedPrefs.getInt("home_theme", 1).coerceIn(homeThemes.indices))
        findViewById<MaterialButton>(R.id.homeThemeButton).setOnClickListener {
            val selected = sharedPrefs.getInt("home_theme", 1).coerceIn(homeThemes.indices)
            AlertDialog.Builder(this).setTitle(R.string.home_theme)
                .setSingleChoiceItems(homeThemes.map { it.name }.toTypedArray(), selected) { dialog, index ->
                    sharedPrefs.edit().putInt("home_theme", index).apply()
                    applyHomeTheme(index)
                    dialog.dismiss()
                }.setNegativeButton(android.R.string.cancel, null).show()
        }
        findViewById<MaterialButton>(R.id.telegramButton).setOnClickListener {
            try {
                startActivity(Intent(Intent.ACTION_VIEW, Uri.parse(getString(R.string.telegram_url))))
            } catch (_: ActivityNotFoundException) {
                Toast.makeText(this, R.string.telegram_unavailable, Toast.LENGTH_SHORT).show()
            }
        }

        val currentDesktop = sharedPrefs.getBoolean(KEY_DESKTOP, false)
        desktopModeSwitch.isChecked = currentDesktop

        // Respect the system animator setting; stagger only on first creation.
        if (savedInstanceState == null &&
            motionAllowed()) {
            listOf<View>(findViewById(R.id.heroPiece), findViewById(R.id.pickerTitle),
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

    private fun motionAllowed(): Boolean =
        Settings.Global.getFloat(contentResolver, Settings.Global.ANIMATOR_DURATION_SCALE, 1f) > 0f &&
            (Build.VERSION.SDK_INT < 26 || ValueAnimator.areAnimatorsEnabled())

    override fun onResume() {
        super.onResume()
        startAmbientMotion()
    }

    override fun onPause() {
        stopAmbientMotion()
        super.onPause()
    }

    private fun startAmbientMotion() {
        stopAmbientMotion()
        if (!motionAllowed()) return
        // One phase animates the sculpture, etched orbit and floating highlights.
        val piece = findViewById<ChessAtelierView>(R.id.heroPiece)
        ambientAnimators += ObjectAnimator.ofFloat(piece, "phase", 0f, 1f).apply {
            duration = 24000L
            repeatCount = ValueAnimator.INFINITE
            interpolator = LinearInterpolator()
            start()
        }
        val brand = findViewById<View>(R.id.brandMark)
        ambientAnimators += ObjectAnimator.ofFloat(brand, View.ALPHA, 1f, 0.65f).apply {
            duration = 3200L
            repeatCount = ValueAnimator.INFINITE
            repeatMode = ValueAnimator.REVERSE
            interpolator = LinearInterpolator()
            start()
        }
    }

    private fun stopAmbientMotion() {
        ambientAnimators.forEach { it.cancel() }
        ambientAnimators.clear()
        findViewById<ChessAtelierView>(R.id.heroPiece).phase = 0f
        findViewById<View>(R.id.brandMark).alpha = 1f
    }

    private fun applyHomeTheme(index: Int) {
        val palette = homeThemes[index]
        val accent = Color.parseColor(palette.accent)
        val background = Color.parseColor(palette.bg)
        val surface = Color.parseColor(palette.surface)
        val text = Color.parseColor(palette.text)
        val muted = Color.parseColor(palette.muted)
        val root = findViewById<ViewGroup>(R.id.pickerRoot)
        root.background = GradientDrawable(GradientDrawable.Orientation.TL_BR,
            intArrayOf(surface, background, background))
        window.statusBarColor = background
        window.navigationBarColor = background
        @Suppress("DEPRECATION")
        window.decorView.systemUiVisibility = if (index == 6) View.SYSTEM_UI_FLAG_LIGHT_STATUS_BAR else 0
        fun recolor(view: View) {
            if (view is TextView) {
                val decorative = view.id == R.id.heroPiece || view.id == R.id.brandMark ||
                    view.text.toString() in listOf("♟", "♞", "›")
                view.setTextColor(if (decorative) accent else if (view.textSize / resources.displayMetrics.scaledDensity < 16) muted else text)
            }
            if (view is MaterialCardView) {
                view.setCardBackgroundColor(surface)
                view.getChildAt(0)?.background = GradientDrawable(
                    GradientDrawable.Orientation.TL_BR, intArrayOf(
                        Color.rgb((Color.red(surface) * 0.88f + Color.red(accent) * 0.12f).toInt(),
                            (Color.green(surface) * 0.88f + Color.green(accent) * 0.12f).toInt(),
                            (Color.blue(surface) * 0.88f + Color.blue(accent) * 0.12f).toInt()), surface))
                view.strokeColor = Color.argb(90, Color.red(accent), Color.green(accent), Color.blue(accent))
                view.rippleColor = ColorStateList.valueOf(Color.argb(35, Color.red(accent), Color.green(accent), Color.blue(accent)))
            }
            if (view is SwitchMaterial) {
                val states = arrayOf(intArrayOf(android.R.attr.state_checked), intArrayOf())
                view.thumbTintList = ColorStateList(states, intArrayOf(accent, muted))
                view.trackTintList = ColorStateList(states, intArrayOf(accent, muted))
                view.setTextColor(text)
            }
            if (view is ViewGroup) for (i in 0 until view.childCount) recolor(view.getChildAt(i))
        }
        recolor(root)
        findViewById<ChessAtelierView>(R.id.heroPiece).setPalette(accent, text)
        findViewById<TextView>(R.id.pickerTitle).setShadowLayer(18f, 0f, 4f,
            Color.argb(24, Color.red(accent), Color.green(accent), Color.blue(accent)))
        findViewById<MaterialButton>(R.id.homeThemeButton).apply {
            this.text = getString(R.string.home_theme_selected, palette.name)
            backgroundTintList = ColorStateList.valueOf(accent)
            setTextColor(if (index == 6) Color.WHITE else Color.parseColor("#091711"))
        }
        findViewById<MaterialButton>(R.id.telegramButton).setTextColor(accent)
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
