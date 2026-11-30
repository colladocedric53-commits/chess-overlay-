package com.orsted.overlay

import org.junit.Assert.*
import org.junit.Test
import kotlin.math.abs
import kotlin.math.sqrt

class KnightMeshTest {
    @Test fun solidMeshHasFiniteVerticesAndUnitNormals() {
        val mesh = KnightMesh.build()
        assertTrue(mesh.isNotEmpty())
        assertEquals(0, mesh.size % 21)
        assertTrue(mesh.all { it.isFinite() })
        for (i in mesh.indices step 7) {
            val length = sqrt(mesh[i+3]*mesh[i+3] + mesh[i+4]*mesh[i+4] + mesh[i+5]*mesh[i+5])
            assertEquals(1f, length, .0001f)
        }
    }
    @Test fun meshIsVolumetricAndHasTwoLitFaces() {
        val mesh = KnightMesh.build()
        val zs = (mesh.indices step 7).map { mesh[it+2] }
        assertTrue(zs.max() - zs.min() > .5f)
        assertTrue(zs.max() - zs.min() < .8f)
        assertTrue((mesh.indices step 7).any { abs(mesh[it+2]-.25f)<.00001f && mesh[it+5]>.99f })
        assertTrue((mesh.indices step 7).any { abs(mesh[it+2]+.25f)<.00001f && mesh[it+5]<-.99f })
    }
    @Test fun noDegenerateTrianglesReachTheRenderer() {
        val mesh = KnightMesh.build()
        for (i in mesh.indices step 21) {
            val ux=mesh[i+7]-mesh[i]; val uy=mesh[i+8]-mesh[i+1]; val uz=mesh[i+9]-mesh[i+2]
            val vx=mesh[i+14]-mesh[i]; val vy=mesh[i+15]-mesh[i+1]; val vz=mesh[i+16]-mesh[i+2]
            val nx=uy*vz-uz*vy; val ny=uz*vx-ux*vz; val nz=ux*vy-uy*vx
            assertTrue(nx*nx+ny*ny+nz*nz > 1e-12f)
        }
    }
}
