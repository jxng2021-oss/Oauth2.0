// Server-rendered landing sections. Motion is limited to <Reveal> wrappers (one-shot, CSS-driven);
// the three editorial sections (Why, Features, Secure by default) are typography only by design.

import { PrimaryCta } from "./auth-cta";
import { Reveal } from "./motion";
import { Eyebrow, Lines, d } from "./primitives";
import HeroVisual from "./hero-visual";
import { FEATURES, SECURITY, STANDARDS, WHY } from "./content";
import SceneHost from "./three/scene-host";
import s from "./landing.module.css";

/* ---------- 01 Hero ---------- */

export function Hero() {
    return (
        <section className={s.hero} aria-labelledby="hero-title">
            {/* Decorative kinetic tile relief behind the whole hero (three/relief-scene.tsx) */}
            <SceneHost scene="relief" priority className={s.heroRelief} />
            <div className={s.heroText}>
                <Eyebrow className={s.heroEyebrow}>OAuth 2.0 · OpenID Connect · Self-hosted</Eyebrow>
                <h1 id="hero-title" className={s.heroTitle}>
                    <span className={s.ln}>
                        <span className={s.heroLine1}>
                            Sign<span className={s.hy}>-</span>in,
                        </span>
                    </span>
                    <span className={s.ln}>
                        <span className={s.heroLine2}>handled.</span>
                    </span>
                </h1>
                <p className={`${s.lead} ${s.heroLead}`}>
                    AuthCore stands between your users and your apps. It checks who they are on its own hosted pages,
                    then hands your app a signed token. You write the product, not the login screen.
                </p>
                <div className={`${s.actions} ${s.heroActions}`}>
                    <PrimaryCta className={s.btnPrimary}>
                        <span className={s.arrow} aria-hidden>
                            →
                        </span>
                    </PrimaryCta>
                    <a href="#how" className={s.btnGhost}>
                        See how it works
                    </a>
                </div>
            </div>
            <HeroVisual />
        </section>
    );
}

/* ---------- 02 Standards ---------- */

export function StandardsStrip() {
    return (
        <Reveal as="section" className={s.strip} aria-label="Standards AuthCore implements" margin="0px 0px -6% 0px">
            <span className={`${s.rule} ${s.stripTop}`} aria-hidden />
            <div className={s.stripInner}>
                <span className={`${s.stripLabel} ${s.rvFade}`} style={d(0.1)}>
                    Built on open standards
                </span>
                <ul className={s.stripList}>
                    {STANDARDS.map((x, i) => (
                        <li key={x} className={s.rvSm} style={d(0.15 + i * 0.055)}>
                            {x}
                        </li>
                    ))}
                </ul>
            </div>
            <span className={`${s.rule} ${s.stripBottom}`} aria-hidden style={d(0.35)} />
        </Reveal>
    );
}

/* ---------- 03 Why AuthCore ---------- */

export function WhySection() {
    return (
        <section className={s.section} aria-labelledby="why-title">
            <Reveal className={s.sectionHead}>
                <Eyebrow className={s.rvFade}>Why AuthCore</Eyebrow>
                <h2 id="why-title" className={s.title}>
                    <Lines
                        lines={[
                            "The part every app needs,",
                            <em key="e" className={s.dimEm}>
                                and nobody should build twice.
                            </em>,
                        ]}
                    />
                </h2>
            </Reveal>
            <div className={s.whyGrid}>
                {WHY.map((w, i) => {
                    const t = 0.2 + i * 0.12;
                    return (
                        <Reveal as="article" key={w.k} className={s.whyCol} margin="0px 0px -12% 0px">
                            {i > 0 && <span className={s.vrule} style={d(0.1 + i * 0.1)} aria-hidden />}
                            <span className={`${s.num} ${s.rvFade}`} style={d(t, 0.3)}>
                                {w.k}
                            </span>
                            <h3 className={`${s.whyTitle} ${s.rv}`} style={d(t + 0.05, 0.6)}>
                                {w.title}
                            </h3>
                            <p className={`${s.whyBody} ${s.rvFade}`} style={d(t + 0.18, 0.5)}>
                                {w.body}
                            </p>
                        </Reveal>
                    );
                })}
            </div>
        </section>
    );
}

/* ---------- 05 Features ---------- */

export function FeaturesSection() {
    return (
        <section id="features" className={`${s.section} ${s.anchor}`} aria-labelledby="features-title">
            <Reveal className={s.sectionHead}>
                <Eyebrow className={s.rvFade}>What&apos;s inside</Eyebrow>
                <h2 id="features-title" className={s.title}>
                    <Lines lines={["What’s inside."]} />
                </h2>
                <p className={`${s.intro} ${s.rv}`} style={d(0.15, 0.55)}>
                    Everything between the click and the dashboard.
                </p>
            </Reveal>
            <div className={s.featGrid}>
                {FEATURES.map((f, i) => {
                    const t = (i % 3) * 0.08;
                    return (
                        <Reveal as="article" key={f.t} className={s.feat} margin="0px 0px -15% 0px">
                            <span className={`${s.rule} ${s.featRule}`} style={d(t, 0.5)} aria-hidden />
                            <h3 className={`${s.featTitle} ${s.rv}`} style={d(t, 0.55)}>
                                {f.t}
                            </h3>
                            <p className={`${s.featBody} ${s.rvFade}`} style={d(t + 0.12, 0.45)}>
                                {f.d}
                            </p>
                        </Reveal>
                    );
                })}
            </div>
        </section>
    );
}

/* ---------- 08 Secure by default ---------- */

export function SecuritySection() {
    return (
        <section className={s.section} aria-labelledby="security-title">
            <Reveal className={s.sectionHead}>
                <h2 id="security-title" className={s.title}>
                    <Lines
                        lines={[
                            "Secure by default.",
                            <em key="e" className={s.dimEm}>
                                The safe choice is the only choice.
                            </em>,
                        ]}
                    />
                </h2>
            </Reveal>
            <Reveal className={s.secGrid} margin="0px 0px -12% 0px">
                <span className={`${s.rule} ${s.secTop}`} aria-hidden />
                {SECURITY.map((x, i) => (
                    <div key={x.n} className={s.sec}>
                        {i > 0 && <span className={s.vrule} style={d(0.15 + i * 0.1)} aria-hidden />}
                        <b className={s.secValue}>
                            <span className={s.ln}>
                                <span className={s.lnIn} style={d(0.1 + i * 0.1, 0.65)}>
                                    {x.n}
                                </span>
                            </span>
                        </b>
                        <span className={`${s.secLabel} ${s.rvFade}`} style={d(0.25 + i * 0.1, 0.45)}>
                            {x.l}
                        </span>
                    </div>
                ))}
                <span className={`${s.rule} ${s.secBottom}`} aria-hidden style={d(0.2)} />
            </Reveal>
        </section>
    );
}
