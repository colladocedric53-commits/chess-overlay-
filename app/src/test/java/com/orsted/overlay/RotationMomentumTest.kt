package com.orsted.overlay

import org.junit.Assert.*
import org.junit.Test

class RotationMomentumTest {
    @Test fun harderFlickTravelsFurtherAndPreservesDirection() {
        val soft=RotationMomentum().apply { release(100f,-50f) }
        val hard=RotationMomentum().apply { release(1000f,-500f) }
        val a=soft.step(.016f);val b=hard.step(.016f)
        assertEquals(a.first*10,b.first,.001f)
        assertEquals(a.second*10,b.second,.001f)
        assertTrue(b.first>0 && b.second<0)
        assertTrue(hard.x<1000f)
    }
    @Test fun dampingIsFrameRateIndependent() {
        val a=RotationMomentum().apply { release(900f,300f) }
        val b=RotationMomentum().apply { release(900f,300f) }
        var ax=0f;var bx=0f
        repeat(60) { ax+=a.step(1f/60f).first }
        repeat(120) { bx+=b.step(1f/120f).first }
        assertEquals(ax,bx,.01f);assertEquals(a.x,b.x,.01f)
    }
    @Test fun brakeDeceleratesWithoutInstantStop() {
        val coast=RotationMomentum().apply { release(1000f,-500f) }
        val brake=RotationMomentum().apply { release(1000f,-500f);brake() }
        assertEquals(1000f,brake.x,0f)
        val delta=brake.step(.016f)
        coast.step(.016f)
        assertTrue(delta.first>0f && delta.second<0f)
        assertTrue(brake.running)
        assertTrue(brake.speed<coast.speed)
        repeat(180) { brake.step(.016f) }
        assertFalse(brake.running)
    }
    @Test fun settlesAndCanBeInterrupted() {
        val m=RotationMomentum().apply { release(2000f,500f) }
        repeat(1000) { m.step(.016f) }
        assertFalse(m.running)
        m.release(600f,300f);m.stop()
        assertEquals(0f,m.step(.016f).first,0f)
        m.release(Float.NaN,0f);assertFalse(m.running)
    }
}
