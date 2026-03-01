import { jsx as _jsx, Fragment as _Fragment, jsxs as _jsxs } from "react/jsx-runtime";
import { useEffect, useMemo, useRef } from 'react';
import './index.css';
export const Space = () => {
    const space = useRef(null);
    const layer = useRef(null);
    // плавность
    let tx = 0, ty = 0;
    let cx = 0, cy = 0;
    function apply() {
        // ограничим, чтоб не укачивало
        // console.log(tx, ty)
        // вращаем сцену
        layer.current.style.transform = `rotateX(${ty}deg) rotateY(${tx}deg)`;
        requestAnimationFrame(apply);
    }
    useEffect(() => {
        const move = (e) => {
            // console.log(tx, ty);
            const cx = window.innerWidth / 2;
            const cy = window.innerHeight / 2;
            // нормализуем от -1 до 1
            const nx = (e.clientX - cx) / cx;
            const ny = (e.clientY - cy) / cy;
            tx = nx * 18;
            ty = -ny * 12; // инвертируем, чтобы вверх было "назад"
            console.log(tx, ty);
        };
        // iOS требует разрешение по клику
        async function enableMotion() {
            console.log("secure", window.isSecureContext, location.protocol);
            console.log("DOE perm fn", typeof DeviceOrientationEvent?.requestPermission);
            console.log("DME perm fn", typeof DeviceMotionEvent?.requestPermission);
            const ask = async (Ctor) => {
                if (typeof Ctor?.requestPermission === "function") {
                    return await Ctor.requestPermission();
                }
                return "granted";
            };
            const o = await ask(DeviceOrientationEvent);
            const m = await ask(DeviceMotionEvent);
            console.log("orientation:", o, "motion:", m);
            window.addEventListener("deviceorientation", (e) => {
                const beta = e.beta ?? 0;
                const gamma = e.gamma ?? 0;
                tx = Math.max(-24, Math.min(24, gamma / 3)); // rotateY
                ty = Math.max(-16, Math.min(16, beta / 4)); // rotateX
            }, { passive: true });
            // window.addEventListener("devicemotion", (e) => {
            //   const beta = e.rotationRate?.beta ?? 0;
            //   const gamma = e.rotationRate?.gamma ?? 0;
            //   tx = Math.max(-10, Math.min(10, gamma / 3)); // rotateY
            //   ty = Math.max(-8,  Math.min(8,  beta  / 4)); // rotateX
            // }, { passive: true });
            document.body.removeEventListener('pointerup', enableMotion);
        }
        document.body.addEventListener("mousemove", move, { passive: true });
        document.body.addEventListener('pointerup', enableMotion);
        apply();
        return () => {
            document.body.removeEventListener('pointerup', enableMotion);
            document.body.removeEventListener("mousemove", move);
        };
    }, []);
    const Dots = useMemo(() => {
        return (_jsx(_Fragment, { children: new Array(200).fill(null).map((_, i) => (_jsx("div", { className: "space__star", style: {
                    transform: `translate3D(${Math.random() * 200 - 100}vh, ${Math.random() * 200 - 100}vh, ${Math.random() * 900 - 450}px)`,
                    width: `8px`,
                    height: `8px`,
                    opacity: Math.random(),
                    // filter: `blur(${Math.random() * 6}px)`,
                }, children: _jsx("div", { className: "space__star_inside", style: {
                        animationDuration: `20s`,
                        animationDelay: `${Math.ceil(Math.random() * 20)}s`,
                    } }) }, i))) }));
    }, []);
    return (_jsxs("div", { className: "space", id: "space", ref: space, children: [_jsx("div", { className: "space__bg" }), _jsx("div", { className: "viewport__layer", children: _jsx("div", { className: "space__layer", ref: layer, children: Dots }) })] }));
};
