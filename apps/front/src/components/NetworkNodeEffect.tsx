import { useEffect, useRef } from "react";

type EffectNode = {
  x: number;
  y: number;
  radius: number;
  dx: number;
  dy: number;
  shake: { x: number; y: number };
};

const NetworkNodesConnection = () => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const ctx = canvas.getContext("2d");
    let animationFrameId: number;

    // ノードの数とプロパティを設定
    const numberOfNodes = 50;
    const nodes: EffectNode[] = [];
    const connectionDistance = 150;
    const shakeDecay = 0.95;

    // キャンバスのリサイズ関数
    const resize = () => {
      canvas.width = window.innerWidth;
      canvas.height = window.innerHeight;
    };

    window.addEventListener("resize", resize);
    resize();

    // ノードを初期化
    for (let i = 0; i < numberOfNodes; i++) {
      nodes.push({
        x: Math.random() * canvas.width,
        y: Math.random() * canvas.height,
        radius: Math.random() * 2 + 1,
        dx: (Math.random() - 0.5) * 2,
        dy: (Math.random() - 0.5) * 2,
        shake: { x: 0, y: 0 },
      });
    }

    // アニメーション関数
    const animate = () => {
      if (!ctx) return;

      ctx.clearRect(0, 0, canvas.width, canvas.height);

      // ノードを描画し、移動させる
      for (const node of nodes) {
        ctx.beginPath();
        ctx.arc(node.x + node.shake.x, node.y + node.shake.y, node.radius, 0, Math.PI * 2);
        ctx.fillStyle = "rgba(100, 149, 237, 0.3)";
        ctx.fill();

        // ノードの位置を更新
        node.x += node.dx;
        node.y += node.dy;

        // 震えの減衰
        node.shake.x *= shakeDecay;
        node.shake.y *= shakeDecay;

        // 画面の端で跳ね返る
        if (node.x < 0 || node.x > canvas.width) node.dx *= -1;
        if (node.y < 0 || node.y > canvas.height) node.dy *= -1;
      }

      // ノード間の接続を描画
      for (let index = 0; index < nodes.length; index++) {
        const nodeA = nodes[index];
        for (const nodeB of nodes.slice(index + 1)) {
          const distance = Math.hypot(nodeA.x - nodeB.x, nodeA.y - nodeB.y);
          if (distance < connectionDistance) {
            ctx.beginPath();
            ctx.moveTo(nodeA.x + nodeA.shake.x, nodeA.y + nodeA.shake.y);
            ctx.lineTo(nodeB.x + nodeB.shake.x, nodeB.y + nodeB.shake.y);
            ctx.strokeStyle = `rgba(100, 149, 237, ${1 - distance / connectionDistance})`;
            ctx.stroke();
          }
        }
      }

      animationFrameId = requestAnimationFrame(animate);
    };

    animate();

    // クリーンアップ関数
    return () => {
      window.removeEventListener("resize", resize);
      cancelAnimationFrame(animationFrameId);
    };
  }, []);

  return <canvas ref={canvasRef} className="absolute inset-0 z-0" />;
};

export default NetworkNodesConnection;
