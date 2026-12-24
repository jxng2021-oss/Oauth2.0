// AuthCore console landing page. Server-rendered composition; the client islands are the nav,
// the auth-aware CTAs, the hero's live layer, the walkthrough, the code tabs and the terminal.
// Section components and copy live in src/components/landing/.

import HandoffStory from "@/components/landing/handoff-story";
import SiteNav from "@/components/landing/site-nav";
import { FeaturesSection, Hero, SecuritySection, StandardsStrip, WhySection } from "@/components/landing/sections";
import {
    ConsoleSection,
    DevelopersSection,
    FinalCta,
    SelfHostedSection,
    SiteFooter,
} from "@/components/landing/showcase";
import s from "@/components/landing/landing.module.css";

export default function ConsoleLandingPage() {
    return (
        <div className={s.page}>
            <SiteNav />
            <main>
                <Hero />
                <StandardsStrip />
                <WhySection />
                <div id="how" className={s.anchor}>
                    <HandoffStory />
                </div>
                <FeaturesSection />
                <DevelopersSection />
                <ConsoleSection />
                <SecuritySection />
                <SelfHostedSection />
                <FinalCta />
            </main>
            <SiteFooter />
        </div>
    );
}
