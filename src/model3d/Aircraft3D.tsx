import { Component, Suspense, useMemo, type ReactNode } from "react";
import { Canvas, useLoader } from "@react-three/fiber";
import { Box3, Vector3 } from "three";
import { GLTFLoader } from "three/examples/jsm/loaders/GLTFLoader.js";
import type { ModelKind } from "../wizard/recipes";
import { attitudeEuler, type Att } from "./attitude";

export type { Att };

// The simple built-in models below are drawn nose +X, up +Y, right wing +Z; they are turned into the
// glTF convention (nose -Z, right +X) by the wrapper group in Aircraft3D.
function Body({ children }: { children?: React.ReactNode }) {
  return (
    <>
      <mesh rotation={[0, 0, Math.PI / 2]}><cylinderGeometry args={[0.11, 0.09, 2.4, 16]} /><meshStandardMaterial color="#d8dde2" /></mesh>
      <mesh position={[1.35, 0, 0]} rotation={[0, 0, -Math.PI / 2]}><coneGeometry args={[0.11, 0.3, 16]} /><meshStandardMaterial color="#e5484d" /></mesh>
      {children}
    </>
  );
}

const Panel = ({ args, pos, rot = [0, 0, 0], color = "#7aa7d6" }: { args: [number, number, number]; pos: [number, number, number]; rot?: [number, number, number]; color?: string }) => (
  <mesh position={pos} rotation={rot}><boxGeometry args={args} /><meshStandardMaterial color={color} /></mesh>
);

function Plane({ kind }: { kind: "plane" | "vtail" }) {
  return (
    <Body>
      <Panel args={[0.55, 0.05, 3.2]} pos={[0.2, 0, 0]} />
      {kind === "plane" ? (
        <>
          <Panel args={[0.35, 0.04, 1.2]} pos={[-1.05, 0.02, 0]} />
          <Panel args={[0.4, 0.5, 0.04]} pos={[-1.05, 0.28, 0]} />
        </>
      ) : (
        <>
          <Panel args={[0.4, 0.55, 0.04]} pos={[-1.05, 0.22, 0.28]} rot={[0.6, 0, 0]} />
          <Panel args={[0.4, 0.55, 0.04]} pos={[-1.05, 0.22, -0.28]} rot={[-0.6, 0, 0]} />
        </>
      )}
    </Body>
  );
}

const Disc = ({ pos, color = "#7aa7d6", r = 0.3, tilt = 0 }: { pos: [number, number, number]; color?: string; r?: number; tilt?: number }) => (
  <group position={pos} rotation={[0, 0, tilt]}>
    <mesh><cylinderGeometry args={[0.07, 0.07, 0.25, 12]} /><meshStandardMaterial color="#555b63" /></mesh>
    <mesh position={[0, 0.16, 0]}><cylinderGeometry args={[r, r, 0.02, 24]} /><meshStandardMaterial color={color} transparent opacity={0.6} /></mesh>
  </group>
);

/** Flying wing. `split` gives each side an inner and an outer elevon in different colours. */
function Wing({ split }: { split?: boolean }) {
  const side = (s: 1 | -1) => (
    <group position={[-0.1, 0, 0.85 * s]} rotation={[0, -0.55 * s, 0]}>
      <mesh><boxGeometry args={[0.8, 0.05, 1.7]} /><meshStandardMaterial color="#b9c4cf" /></mesh>
      {split ? (
        <>
          <mesh position={[-0.33, 0.01, -s * 0.43]}><boxGeometry args={[0.2, 0.06, 0.8]} /><meshStandardMaterial color="#f5a524" /></mesh>
          <mesh position={[-0.33, 0.01, s * 0.43]}><boxGeometry args={[0.2, 0.06, 0.8]} /><meshStandardMaterial color="#2f9e44" /></mesh>
        </>
      ) : (
        <mesh position={[-0.33, 0.01, 0]}><boxGeometry args={[0.2, 0.06, 1.5]} /><meshStandardMaterial color="#e5484d" /></mesh>
      )}
    </group>
  );
  return (
    <>
      <mesh rotation={[0, 0, Math.PI / 2]} position={[0.1, 0, 0]}><cylinderGeometry args={[0.1, 0.1, 0.9, 16]} /><meshStandardMaterial color="#d8dde2" /></mesh>
      <mesh position={[0.62, 0, 0]} rotation={[0, 0, -Math.PI / 2]}><coneGeometry args={[0.1, 0.25, 16]} /><meshStandardMaterial color="#e5484d" /></mesh>
      {side(1)}{side(-1)}
      <Panel args={[0.3, 0.3, 0.03]} pos={[-0.55, 0.12, 1.6]} />
      <Panel args={[0.3, 0.3, 0.03]} pos={[-0.55, 0.12, -1.6]} />
    </>
  );
}

/** Plane with two tilting front motors on the wing and one rear motor, flying as a tricopter. */
function TiltTri() {
  return (
    <Body>
      <Panel args={[0.55, 0.05, 3.2]} pos={[0.2, 0, 0]} />
      <Panel args={[0.35, 0.04, 1.0]} pos={[-1.1, 0.02, 0]} />
      <Panel args={[0.4, 0.45, 0.04]} pos={[-1.1, 0.25, 0]} />
      <Disc pos={[0.45, 0.1, 1.05]} tilt={-0.7} color="#e5484d" />
      <Disc pos={[0.45, 0.1, -1.05]} tilt={-0.7} color="#e5484d" />
      <Disc pos={[-0.95, 0.12, 0]} />
    </Body>
  );
}

function Multi({ arms, plus }: { arms: number; plus: boolean }) {
  const offset = plus ? 0 : Math.PI / arms; // X layouts put the first arm between nose and the side
  return (
    <>
      <mesh><boxGeometry args={[0.5, 0.12, 0.35]} /><meshStandardMaterial color="#d8dde2" /></mesh>
      <mesh position={[0.3, 0, 0]} rotation={[0, 0, -Math.PI / 2]}><coneGeometry args={[0.07, 0.2, 12]} /><meshStandardMaterial color="#e5484d" /></mesh>
      {Array.from({ length: arms }, (_, i) => {
        const a = offset + (i * 2 * Math.PI) / arms;
        const front = Math.cos(a) > 0.2;
        return (
          <group key={i} rotation={[0, -a, 0]}>
            <mesh position={[0.6, 0, 0]}><boxGeometry args={[1.2, 0.06, 0.07]} /><meshStandardMaterial color="#555b63" /></mesh>
            <mesh position={[1.2, 0.06, 0]}><cylinderGeometry args={[0.32, 0.32, 0.02, 24]} /><meshStandardMaterial color={front ? "#e5484d" : "#7aa7d6"} transparent opacity={0.65} /></mesh>
          </group>
        );
      })}
    </>
  );
}

/** A bundled glTF, centred and scaled so its largest side is `size`. */
function Gltf({ url, size }: { url: string; size: number }) {
  const gltf = useLoader(GLTFLoader, url);
  const { obj, scale, centre } = useMemo(() => {
    const o = gltf.scene.clone(true);
    const box = new Box3().setFromObject(o);
    const dims = box.getSize(new Vector3());
    return { obj: o, scale: size / Math.max(dims.x, dims.y, dims.z), centre: box.getCenter(new Vector3()) };
  }, [gltf, size]);
  return <group scale={scale}><primitive object={obj} position={[-centre.x, -centre.y, -centre.z]} /></group>;
}

/** If a model file is missing or corrupt, draw the simple model instead of breaking the page. */
class Fallback extends Component<{ fallback: ReactNode; children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  render() { return this.state.failed ? this.props.fallback : this.props.children; }
}

function Simple({ model }: { model: ModelKind }) {
  return (
    <group rotation={[0, Math.PI / 2, 0]}>
      {model.type === "multi" ? <Multi arms={model.arms} plus={model.plus} />
        : model.type === "wing" || model.type === "wingsplit" ? <Wing split={model.type === "wingsplit"} />
        : model.type === "tilttri" ? <TiltTri /> : <Plane kind={model.type} />}
    </group>
  );
}

export function Aircraft3D({ model, attitude, height = 260 }: { model: ModelKind; attitude?: Att; height?: number }) {
  const rot = attitudeEuler(attitude ?? { roll: 0, pitch: 0, yaw: 0 });
  const simple = <Simple model={model} />;
  return (
    <div style={{ height, background: "linear-gradient(#cfe3f5,#f2f6fa)", borderRadius: 8 }} aria-label="3D aircraft model">
      <Canvas camera={{ position: [-3.4, 2.1, 3.4], fov: 40 }} onCreated={({ camera }) => camera.lookAt(0, 0, 0)}>
        <ambientLight intensity={0.8} />
        <directionalLight position={[3, 5, 2]} intensity={1.2} />
        <gridHelper args={[8, 16, "#9bb", "#cde"]} position={[0, -1.2, 0]} />
        <group rotation={rot}>
          {model.gltf ? (
            <Fallback key={model.gltf} fallback={simple}>
              <Suspense fallback={simple}><Gltf url={import.meta.env.BASE_URL + model.gltf} size={model.type === "multi" ? 4 : 4.6} /></Suspense>
            </Fallback>
          ) : simple}
        </group>
      </Canvas>
    </div>
  );
}
