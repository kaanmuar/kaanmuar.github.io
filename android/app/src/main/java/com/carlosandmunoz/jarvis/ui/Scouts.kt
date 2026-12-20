package com.carlosandmunoz.jarvis.ui

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import com.carlosandmunoz.jarvis.JarvisViewModel
import com.carlosandmunoz.jarvis.UiState
import com.carlosandmunoz.jarvis.data.ago
import com.carlosandmunoz.jarvis.data.fmt
import com.carlosandmunoz.jarvis.data.isOk
import com.carlosandmunoz.jarvis.data.num
import com.carlosandmunoz.jarvis.data.obj
import com.carlosandmunoz.jarvis.data.objs
import com.carlosandmunoz.jarvis.data.str

/** Jarvis > Scouts (#4242): engagement, tool, trending, field-sweep, hound, buffer-media, agency. */
@Composable
fun ScoutsScreen(s: UiState, vm: JarvisViewModel, modifier: Modifier = Modifier) {
    Column(modifier = modifier.fillMaxWidth()) {
        val ext = s.snapshot.obj("external")
        val raw = ext.obj("scouts")
        val data = raw?.takeIf { it.isOk() }
        if (data == null) {
            ExtTabWait("Scouts", "scouts-wait", raw, "Pull down to load scout health and digests.")
            Needs(raw)
            return@Column
        }

        ExtSectionPanel("scouts-health", "Scout health", data.obj("health"), "Scout health not loaded.") { block ->
            ExtKpiBlock(block)
            ExtRowList(block.objs("rows"), "Cadence and last run per scout.")
        }

        ExtSectionPanel("scouts-engagement", "Engagement scout", data.obj("engagement"), "Engagement scout idle.") { block ->
            KpiPairs(listOf(
                KpiData("Runs", fmt(block.num("runs"))),
                KpiData("Drafts", fmt(block.num("drafts"))),
                KpiData("Last run", ago(block.str("at")) ?: "—", alert = block.str("stale") == "true"),
            ))
            ExtRowList(block.objs("rows"), "Meta scout and reply field.")
        }

        ExtSectionPanel("scouts-tools", "Tool scout", data.obj("tools"), "Tool scout idle.") { block ->
            ExtRowList(block.objs("rows"), "Arsenal reviews and tool-scout drafts.")
        }

        ExtSectionPanel("scouts-trending", "Trending", data.obj("trending"), "Trending scout idle.") { block ->
            ExtRowList(block.objs("rows"), "Trending drafts queue (#3814).")
        }

        ExtSectionPanel("scouts-posts", "Posts scout", data.obj("posts"), "Posts scout idle.") { block ->
            block.str("summary")?.let { Muted(it) }
            KpiPairs(listOf(
                KpiData("Drafts", fmt(block.num("drafts"))),
                KpiData("Updated", ago(block.str("at")) ?: "—"),
            ))
            ExtRowList(block.objs("rows"), "Daily 2D/3D posts, cards and flyers (#5404); review only.")
        }

        ExtSectionPanel("scouts-field-sweep", "Field sweep", data.obj("field-sweep"), "Field sweep idle.") { block ->
            block.str("summary")?.let { Muted(it) }
            ExtRowList(block.objs("rows"), "Daily proposals for the social hub.")
        }

        ExtSectionPanel("scouts-hound", "Hound pack", data.obj("hound"), "Hound pack idle.") { block ->
            block.str("summary")?.let { Muted(it) }
            KpiPairs(listOf(
                KpiData("Queued", fmt(block.num("queued"))),
                KpiData("Updated", ago(block.str("at")) ?: "—"),
            ))
            ExtRowList(block.objs("rows"), "Inverse-funnel leads (#4581 / #4599).")
        }

        ExtSectionPanel("scouts-buffer-media", "Buffer media", data.obj("buffer-media"), "Buffer media scout idle.") { block ->
            block.str("summary")?.let { Muted(it) }
            ExtRowList(block.objs("rows"), "LinkedIn document / ledger media watch (#4681).")
        }

        ExtSectionPanel("scouts-promoter", "Promoter", data.obj("promoter"), "Promoter scout idle.") { block ->
            block.str("summary")?.let { Muted(it) }
            ExtRowList(block.objs("rows"), "Directories/galleries outreach targets (#4151).")
        }

        ExtSectionPanel("scouts-agency-prospect", "Agency prospect (learn)", data.obj("agency-prospect"), "Agency learn idle until ingest.") { block ->
            block.str("summary")?.let { Muted(it) }
            ExtRowList(block.objs("rows"), "Private Sheet growth (#4638 / #4641).")
        }

        ExtSectionPanel("scouts-email-prospect", "Email prospect (EP5391)", data.obj("email-prospect"), "Email-prospect idle until Instantly monitor.") { block ->
            block.str("summary")?.let { Muted(it) }
            ExtRowList(block.objs("rows"), "Gmail→ICP→Instantly Sequence C monitor (#5391).")
        }

        ExtSectionPanel("scouts-live-reports", "Live Reports", data.obj("live-reports"), "Live Reports scout idle.") { block ->
            block.str("summary")?.let { Muted(it) }
            ExtRowList(block.objs("rows"), "Index + since + CI watch; catch-up dispatch (#4723).")
        }

        ExtSectionPanel("scouts-pages-weight", "Pages weight", data.obj("pages-weight"), "Pages weight scout idle.") { block ->
            block.str("summary")?.let { Muted(it) }
            ExtRowList(block.objs("rows"), "Pages artifact vs the 1 GiB cap; heavy groups ride the batch Release (#4740).")
        }

        ExtSectionPanel("scouts-marketing-health", "Marketing health", data.obj("marketing-health"), "Marketing health scout idle.") { block ->
            block.str("summary")?.let { Muted(it) }
            ExtRowList(block.objs("rows"), "LinkedIn day empty streak + company URL pool (#5352).")
        }

        ExtSectionPanel("scouts-holidays", "Holiday boost", data.obj("holidays"), "Holiday scout idle until the daily boost.") { block ->
            block.str("summary")?.let { Muted(it) }
            ExtRowList(block.objs("rows"), "Prospect boost grows daily in the 14 days before a holiday (#5403). Campaigns keep sending.")
        }

        ExtSectionPanel("scouts-repo-clones", "Repo clones", data.obj("repo-clones"), "Repo clone scout idle.") { block ->
            block.str("summary")?.let { Muted(it) }
            ExtRowList(block.objs("rows"), "Blindar fork / canary radar (#4903 / #4988).")
        }

        ExtSectionPanel("scouts-agency", "Agency prospects + buy-click", data.obj("agency"), "Agency scout idle until outreach sync.") { block ->
            block.str("summary")?.let { Muted(it) }
            KpiPairs(listOf(
                KpiData("Master rows", fmt(block.num("masterRows"))),
                KpiData("Updated", ago(block.str("at")) ?: "—"),
            ))
            ExtRowList(block.objs("rows"), "Agency scout + Instantly buy-click (#4638 / #4656).")
        }

        ExtSectionPanel("scouts-handoff", "Handoffs", data.obj("handoff"), "No handoffs queued.") { block ->
            ExtRowList(block.objs("rows"), "Scout → Jarvis handoff notes.")
        }

        ExtSectionPanel("scouts-digest", "Digest", data.obj("digest"), "No digest yet.") { block ->
            block.str("summary")?.let { Muted(it) }
            ExtRowList(block.objs("rows"), "Latest scout digest across runs.")
        }

        ExtLinksPanel("scouts-links", data.obj("links"))
        ExtActionsPanel("scouts", "scouts-actions", data.obj("actions"), s.running) { key, op, body, note ->
            vm.act(key, op, body, note)
        }
        Needs(raw)
    }
}
