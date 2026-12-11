package com.carlosandmunoz.jarvis.data

/** Email/refresh storage Auth needs; Vault implements this, tests use a map (#4537). */
interface AuthVault {
    fun get(name: String): String?
    fun put(name: String, value: String?)
}
