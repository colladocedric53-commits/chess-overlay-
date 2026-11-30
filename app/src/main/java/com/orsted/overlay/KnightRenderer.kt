package com.orsted.overlay

import android.opengl.GLES20.*
import android.opengl.GLSurfaceView
import android.opengl.Matrix
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.nio.FloatBuffer
import javax.microedition.khronos.egl.EGLConfig
import javax.microedition.khronos.opengles.GL10
import kotlin.math.*

/** A solid beveled mesh with depth-tested faces, a turned pedestal and lit materials. */
class KnightRenderer(private val onFailure: () -> Unit = {}) : GLSurfaceView.Renderer {
    private var failed = false
    private var program = 0
    private lateinit var vertices: FloatBuffer
    private var count = 0
    private val projection = FloatArray(16)
    private val view = FloatArray(16)
    private val model = FloatArray(16)
    private val mv = FloatArray(16)
    private val mvp = FloatArray(16)
    private val rotation = FloatArray(16)
    private val rotationLock = Any()
    @Volatile private var accent = floatArrayOf(.64f, .8f, .47f)
    @Volatile private var background = floatArrayOf(.078f, .082f, .094f)
    private var mvpLocation = 0
    private var mvLocation = 0
    private var accentLocation = 0
    private var positionLocation = 0
    private var normalLocation = 0
    private var materialLocation = 0

    init {
        Matrix.setIdentityM(rotation, 0)
        Matrix.rotateM(rotation, 0, -8f, 1f, 0f, 0f)
        Matrix.rotateM(rotation, 0, -24f, 0f, 1f, 0f)
    }

    fun palette(color: Int, bg: Int) {
        accent = floatArrayOf(android.graphics.Color.red(color)/255f, android.graphics.Color.green(color)/255f, android.graphics.Color.blue(color)/255f)
        background = floatArrayOf(android.graphics.Color.red(bg)/255f, android.graphics.Color.green(bg)/255f, android.graphics.Color.blue(bg)/255f)
    }

    /** Rotate the model, never its translation, camera distance or scale. */
    fun rotate(dx: Float, dy: Float) {
        val length = sqrt(dx * dx + dy * dy)
        if (length < .001f) return
        val delta = FloatArray(16)
        val result = FloatArray(16)
        Matrix.setRotateM(delta, 0, length * .55f, dy / length, dx / length, 0f)
        synchronized(rotationLock) {
            Matrix.multiplyMM(result, 0, delta, 0, rotation, 0)
            System.arraycopy(result, 0, rotation, 0, 16)
        }
    }

    override fun onSurfaceCreated(gl: GL10?, config: EGLConfig?) {
        failed = false
        try { createResources() } catch (error: RuntimeException) {
            failed = true
            android.util.Log.e("Orsted3D", "3D initialization failed", error)
            onFailure()
        }
    }

    private fun createResources() {
        glEnable(GL_DEPTH_TEST)
        glEnable(GL_CULL_FACE)
        val vertex = """
            attribute vec3 aPosition;
            attribute vec3 aNormal;
            attribute float aMaterial;
            uniform mat4 uMVP;
            uniform mat4 uMV;
            varying vec3 vPosition;
            varying vec3 vNormal;
            varying float vMaterial;
            void main() {
                vPosition = (uMV * vec4(aPosition, 1.0)).xyz;
                vNormal = mat3(uMV) * aNormal;
                vMaterial = aMaterial;
                gl_Position = uMVP * vec4(aPosition, 1.0);
            }
        """.trimIndent()
        val fragment = """
            precision mediump float;
            uniform vec3 uAccent;
            varying vec3 vPosition;
            varying vec3 vNormal;
            varying float vMaterial;
            void main() {
                vec3 n = normalize(vNormal);
                vec3 eye = normalize(-vPosition);
                vec3 light = normalize(vec3(-3.0, 5.0, 4.0) - vPosition);
                float diffuse = max(dot(n, light), 0.0);
                float specular = pow(max(dot(n, normalize(light + eye)), 0.0), 48.0);
                float rim = pow(1.0 - max(dot(n, eye), 0.0), 3.0);
                vec3 metal = mix(uAccent * 0.30, vec3(0.8, 0.86, 0.9), 0.38);
                if (vMaterial > 0.5) metal = vec3(0.025, 0.035, 0.04);
                vec3 color = metal * (0.3 + 0.8 * diffuse) + vec3(specular * 0.7) + uAccent * rim * 0.55;
                gl_FragColor = vec4(color, 1.0);
            }
        """.trimIndent()
        fun shader(type: Int, source: String): Int {
            val shader = glCreateShader(type)
            glShaderSource(shader, source); glCompileShader(shader)
            val status = IntArray(1); glGetShaderiv(shader, GL_COMPILE_STATUS, status, 0)
            check(status[0] != 0) { glGetShaderInfoLog(shader) }
            return shader
        }
        val vs = shader(GL_VERTEX_SHADER, vertex)
        val fs = shader(GL_FRAGMENT_SHADER, fragment)
        program = glCreateProgram()
        glAttachShader(program, vs); glAttachShader(program, fs); glLinkProgram(program)
        val linked = IntArray(1); glGetProgramiv(program, GL_LINK_STATUS, linked, 0)
        check(linked[0] != 0) { glGetProgramInfoLog(program) }
        glDeleteShader(vs); glDeleteShader(fs)
        mvpLocation = glGetUniformLocation(program, "uMVP")
        mvLocation = glGetUniformLocation(program, "uMV")
        accentLocation = glGetUniformLocation(program, "uAccent")
        positionLocation = glGetAttribLocation(program, "aPosition")
        normalLocation = glGetAttribLocation(program, "aNormal")
        materialLocation = glGetAttribLocation(program, "aMaterial")
        val mesh = KnightMesh.build()
        count = mesh.size / 7
        vertices = ByteBuffer.allocateDirect(mesh.size * 4).order(ByteOrder.nativeOrder()).asFloatBuffer().apply { put(mesh); position(0) }
        Matrix.setLookAtM(view, 0, 0f, 0f, 5f, 0f, 0f, 0f, 0f, 1f, 0f)
    }

    override fun onSurfaceChanged(gl: GL10?, width: Int, height: Int) {
        glViewport(0, 0, width, height)
        val aspect = width.toFloat()/maxOf(height, 1)
        val fov = if (aspect < 1f) Math.toDegrees(2.0 * atan(tan(Math.toRadians(20.0)) / maxOf(aspect, .1f))).toFloat() else 40f
        Matrix.perspectiveM(projection, 0, fov, aspect, .1f, 20f)
    }

    override fun onDrawFrame(gl: GL10?) {
        if (failed) return
        val bg = background
        glClearColor(bg[0], bg[1], bg[2], 1f)
        glClear(GL_COLOR_BUFFER_BIT or GL_DEPTH_BUFFER_BIT)
        glUseProgram(program)
        synchronized(rotationLock) { System.arraycopy(rotation, 0, model, 0, 16) }
        Matrix.multiplyMM(mv, 0, view, 0, model, 0)
        Matrix.multiplyMM(mvp, 0, projection, 0, mv, 0)
        glUniformMatrix4fv(mvpLocation, 1, false, mvp, 0)
        glUniformMatrix4fv(mvLocation, 1, false, mv, 0)
        glUniform3fv(accentLocation, 1, accent, 0)
        vertices.position(0); glVertexAttribPointer(positionLocation, 3, GL_FLOAT, false, 28, vertices)
        vertices.position(3); glVertexAttribPointer(normalLocation, 3, GL_FLOAT, false, 28, vertices)
        vertices.position(6); glVertexAttribPointer(materialLocation, 1, GL_FLOAT, false, 28, vertices)
        glEnableVertexAttribArray(positionLocation); glEnableVertexAttribArray(normalLocation); glEnableVertexAttribArray(materialLocation)
        glDrawArrays(GL_TRIANGLES, 0, count)
    }
}

/** Procedurally generated geometry, no network model downloads or external runtime. */
object KnightMesh {
    private data class P(val x: Float, val y: Float, val z: Float)
    fun build(): FloatArray {
        val output = ArrayList<Float>()
        fun triangle(a: P, b: P, c: P, material: Float = 0f) {
            val ux=b.x-a.x; val uy=b.y-a.y; val uz=b.z-a.z
            val vx=c.x-a.x; val vy=c.y-a.y; val vz=c.z-a.z
            val nx=uy*vz-uz*vy; val ny=uz*vx-ux*vz; val nz=ux*vy-uy*vx
            val length=sqrt(nx*nx+ny*ny+nz*nz)
            if (length < .000001f) return
            for (p in listOf(a,b,c)) output.addAll(listOf(p.x,p.y,p.z,nx/length,ny/length,nz/length,material))
        }
        // Counterclockwise profile, with a forward muzzle, ears and pointed mane.
        val source = listOf(82 to 173,104 to 129,102 to 112,87 to 106,65 to 116,46 to 105,
            52 to 88,82 to 56,79 to 29,101 to 44,117 to 23,126 to 51,146 to 60,
            137 to 65,159 to 80,147 to 83,168 to 103,153 to 102,164 to 126,150 to 121,145 to 144,157 to 173)
        var profile = source.map { (x,y) -> P((x-108)/90f,(110-y)/90f,0f) }
        val area = profile.indices.sumOf { i ->
            val a=profile[i]; val b=profile[(i+1)%profile.size]; (a.x*b.y-b.x*a.y).toDouble()
        }
        if (area < 0) profile = profile.reversed()
        // Ear-clipped front/back faces; bevel rings provide real thickness at every angle.
        val remaining = profile.indices.toMutableList()
        fun cross(a:P,b:P,c:P) = (b.x-a.x)*(c.y-a.y)-(b.y-a.y)*(c.x-a.x)
        fun inside(p:P,a:P,b:P,c:P) = cross(a,b,p)>=0 && cross(b,c,p)>=0 && cross(c,a,p)>=0
        var guard=0
        while (remaining.size>2 && guard++<1000) {
            var found=false
            for (i in remaining.indices) {
                val ai=remaining[(i+remaining.size-1)%remaining.size]; val bi=remaining[i]; val ci=remaining[(i+1)%remaining.size]
                val a=profile[ai]; val b=profile[bi]; val c=profile[ci]
                if (cross(a,b,c)<=.000001f) continue
                if (remaining.any { it!=ai && it!=bi && it!=ci && inside(profile[it],a,b,c) }) continue
                triangle(a.copy(z=.25f),b.copy(z=.25f),c.copy(z=.25f))
                triangle(c.copy(z=-.25f),b.copy(z=-.25f),a.copy(z=-.25f))
                remaining.removeAt(i); found=true; break
            }
            check(found) { "Knight profile could not be triangulated" }
        }
        val rings = listOf(.25f to 1f,.18f to 1.045f,-.18f to 1.045f,-.25f to 1f)
        for (r in 0 until rings.lastIndex) for (i in profile.indices) {
            val j=(i+1)%profile.size
            fun point(k:Int, ring:Int):P { val (z,scale)=rings[ring]; val p=profile[k]; return P(p.x*scale,p.y*scale,z) }
            val a=point(i,r); val b=point(i,r+1); val c=point(j,r+1); val d=point(j,r)
            triangle(a,b,c); triangle(a,c,d)
        }
        // Turned base: concentric rings joined into a watertight volume.
        val base = listOf(-1.03f to 0f,-1.03f to .7f,-.96f to .76f,-.87f to .76f,
            -.82f to .65f,-.77f to .63f,-.72f to .58f,-.68f to .55f,-.68f to 0f)
        for (r in 0 until base.lastIndex) for (i in 0 until 64) {
            fun p(ring:Int, step:Int):P { val (y,radius)=base[ring]; val angle=step*2.0*PI/64; return P((cos(angle)*radius).toFloat(),y,(sin(angle)*radius).toFloat()) }
            val a=p(r,i); val b=p(r,i+1); val c=p(r+1,i+1); val d=p(r+1,i)
            triangle(a,c,b); triangle(a,d,c)
        }
        // Eyes exist on both actual faces, not a camera-facing billboard.
        triangle(P(-.27f,.30f,.252f),P(-.11f,.36f,.252f),P(-.31f,.40f,.252f),1f)
        triangle(P(-.31f,.40f,-.252f),P(-.11f,.36f,-.252f),P(-.27f,.30f,-.252f),1f)
        return output.toFloatArray()
    }
}
