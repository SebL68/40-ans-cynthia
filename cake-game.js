(() => {
  'use strict';

  const canvas = document.getElementById('cake-canvas');
  if (!canvas) return;

  const section = document.getElementById('cake-game');
  const fallback = document.getElementById('cake-game-fallback');
  const status = document.getElementById('cake-game-status');
  const hint = document.getElementById('cake-game-hint');
  const resetButton = document.getElementById('cake-game-reset');
  const toolButtons = Array.from(document.querySelectorAll('[data-cake-tool]'));

  function showFallback(message) {
    if (fallback) {
      fallback.textContent = message;
      fallback.hidden = false;
    }
    canvas.style.display = 'none';
    if (hint) hint.hidden = true;
  }

  if (!window.THREE || !window.CANNON) {
    showFallback('Le jeu 3D ne peut pas être chargé. Vérifiez les fichiers dans le dossier vendor.');
    return;
  }

  const THREE = window.THREE;
  const CANNON = window.CANNON;

  const CAKE_RADIUS = 2.05;
  const CAKE_HEIGHT = 1.5;
  const CAKE_BASE = 0.2;
  const SEGMENTS = 48;
  const EPSILON = 0.00001;
  const LEVELS = [0, 0.18, 0.32, 0.95, 1.1, 1.25, 1.5].map((value) => value + CAKE_BASE);
  const CUT_HEIGHT = CAKE_BASE + CAKE_HEIGHT * 0.55;
  const TOOL_HINTS = {
    cut: 'Glissez depuis n’importe où pour couper',
    hand: 'Attrapez un morceau pour le déplacer',
  };

  let renderer;
  let scene;
  let camera;
  let world;
  let cakeTableContactMaterial;
  let cakeCakeContactMaterial;
  let pieces = [];
  let sprinkles = [];
  let activePointer = null;
  let handDrag = null;
  let tool = 'cut';
  let cutCount = 0;
  let running = false;
  let lastTime = 0;
  let orientationListening = false;
  let orientationPermissionRequested = false;
  const orientationTarget = { x: 0, y: 0 };
  const orientationCurrent = { x: 0, y: 0 };

  const raycaster = new THREE.Raycaster();
  const pointer = new THREE.Vector2();
  const cuttingPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -CUT_HEIGHT);
  const up = new THREE.Vector3(0, 1, 0);
  const cakePhysicsMaterial = new CANNON.Material('cake');
  const tablePhysicsMaterial = new CANNON.Material('table');

  const cakeMaterial = new THREE.MeshStandardMaterial({
    color: 0xffffff,
    roughness: 0.62,
    metalness: 0,
  });

  cakeMaterial.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader.replace(
      '#include <common>',
      '#include <common>\nattribute float cakeY;\nvarying float vCakeY;'
    );
    shader.vertexShader = shader.vertexShader.replace(
      '#include <begin_vertex>',
      '#include <begin_vertex>\nvCakeY = cakeY;'
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <common>',
      '#include <common>\nvarying float vCakeY;'
    );
    shader.fragmentShader = shader.fragmentShader.replace(
      '#include <color_fragment>',
      `#include <color_fragment>
      float cakeLocalY = vCakeY - ${CAKE_BASE.toFixed(3)};
      vec3 cakeColor = vec3(0.95, 0.68, 0.30);
      if (cakeLocalY < 0.18) {
        cakeColor = vec3(0.72, 0.38, 0.16);
      } else if (cakeLocalY < 0.32) {
        cakeColor = vec3(1.0, 0.91, 0.72);
      } else if (cakeLocalY < 0.95) {
        cakeColor = vec3(0.95, 0.68, 0.30);
      } else if (cakeLocalY < 1.10) {
        cakeColor = vec3(1.0, 0.91, 0.72);
      } else if (cakeLocalY < 1.25) {
        cakeColor = vec3(0.95, 0.68, 0.30);
      } else {
        cakeColor = vec3(0.52, 0.10, 0.18);
      }
      diffuseColor.rgb = cakeColor;`
    );
  };
  cakeMaterial.customProgramCacheKey = () => 'cynthia-cake-layers-v1';

  function makeVertex(x, y, z) {
    return { p: new THREE.Vector3(x, y, z), cakeY: y };
  }

  function cloneVertex(vertex) {
    return { p: vertex.p.clone(), cakeY: vertex.cakeY };
  }

  function quantize(vector, precision = 100000) {
    return `${Math.round(vector.x * precision)},${Math.round(vector.y * precision)},${Math.round(vector.z * precision)}`;
  }

  function createInitialCake() {
    const rings = LEVELS.map((y) => Array.from({ length: SEGMENTS }, (_, index) => {
      const angle = (index / SEGMENTS) * Math.PI * 2;
      return makeVertex(
        Math.cos(angle) * CAKE_RADIUS,
        y,
        Math.sin(angle) * CAKE_RADIUS
      );
    }));

    const polygons = [];
    polygons.push(rings[0].map(cloneVertex));
    polygons.push(rings[rings.length - 1].slice().reverse().map(cloneVertex));

    for (let level = 0; level < rings.length - 1; level += 1) {
      for (let index = 0; index < SEGMENTS; index += 1) {
        const next = (index + 1) % SEGMENTS;
        polygons.push([
          cloneVertex(rings[level][index]),
          cloneVertex(rings[level + 1][index]),
          cloneVertex(rings[level + 1][next]),
          cloneVertex(rings[level][next]),
        ]);
      }
    }

    return polygons;
  }

  function cleanPolygon(polygon) {
    const cleaned = [];
    for (const vertex of polygon) {
      if (!cleaned.length || cleaned[cleaned.length - 1].p.distanceToSquared(vertex.p) > 0.0000000001) {
        cleaned.push(vertex);
      }
    }
    if (cleaned.length > 1 && cleaned[0].p.distanceToSquared(cleaned[cleaned.length - 1].p) < 0.0000000001) {
      cleaned.pop();
    }

    let changed = true;
    while (changed && cleaned.length > 3) {
      changed = false;
      for (let index = 0; index < cleaned.length; index += 1) {
        const previous = cleaned[(index - 1 + cleaned.length) % cleaned.length];
        const current = cleaned[index];
        const next = cleaned[(index + 1) % cleaned.length];
        const first = current.p.clone().sub(previous.p);
        const second = next.p.clone().sub(current.p);
        if (
          first.lengthSq() > 0.0000000001 &&
          second.lengthSq() > 0.0000000001 &&
          first.dot(second) > 0 &&
          first.clone().cross(second).lengthSq() < 0.0000000001
        ) {
          cleaned.splice(index, 1);
          changed = true;
          break;
        }
      }
    }

    return cleaned;
  }

  function clipPolygon(polygon, normal, constant, keepNegative, intersections) {
    const result = [];

    for (let index = 0; index < polygon.length; index += 1) {
      const current = polygon[index];
      const next = polygon[(index + 1) % polygon.length];
      const currentDistance = current.p.dot(normal) + constant;
      const nextDistance = next.p.dot(normal) + constant;
      const currentInside = keepNegative ? currentDistance <= EPSILON : currentDistance >= -EPSILON;
      const nextInside = keepNegative ? nextDistance <= EPSILON : nextDistance >= -EPSILON;

      if (Math.abs(currentDistance) <= EPSILON) intersections.push(cloneVertex(current));
      if (currentInside) result.push(cloneVertex(current));

      if (currentInside !== nextInside) {
        const amount = currentDistance / (currentDistance - nextDistance);
        const position = current.p.clone().lerp(next.p, amount);
        const cakeY = current.cakeY + (next.cakeY - current.cakeY) * amount;
        const intersection = { p: position, cakeY };
        result.push(intersection);
        intersections.push(cloneVertex(intersection));
      }
    }

    return cleanPolygon(result);
  }

  function uniqueVertices(vertices) {
    const unique = new Map();
    for (const vertex of vertices) {
      const key = quantize(vertex.p, 10000);
      if (!unique.has(key)) unique.set(key, vertex);
    }
    return Array.from(unique.values());
  }

  function makeCap(vertices, normal, negativeSide) {
    const points = uniqueVertices(vertices);
    if (points.length < 3) return [];

    const center = new THREE.Vector3();
    points.forEach((vertex) => center.add(vertex.p));
    center.multiplyScalar(1 / points.length);

    const basisU = new THREE.Vector3().crossVectors(up, normal);
    if (basisU.lengthSq() < EPSILON) basisU.crossVectors(new THREE.Vector3(1, 0, 0), normal);
    basisU.normalize();
    const basisV = new THREE.Vector3().crossVectors(normal, basisU).normalize();

    const angle = (vertex) => {
      const relative = vertex.p.clone().sub(center);
      return Math.atan2(relative.dot(basisV), relative.dot(basisU));
    };

    points.sort((first, second) => angle(first) - angle(second));
    if (!negativeSide) points.reverse();
    return cleanPolygon(points);
  }

  function polygonsVolume(polygons) {
    let volume = 0;
    for (const polygon of polygons) {
      for (let index = 1; index < polygon.length - 1; index += 1) {
        const first = polygon[0].p;
        const second = polygon[index].p;
        const third = polygon[index + 1].p;
        volume += first.dot(second.clone().cross(third)) / 6;
      }
    }
    return Math.abs(volume);
  }

  function clipPiece(polygons, normal, constant) {
    let minimum = Infinity;
    let maximum = -Infinity;

    for (const polygon of polygons) {
      for (const vertex of polygon) {
        const distance = vertex.p.dot(normal) + constant;
        minimum = Math.min(minimum, distance);
        maximum = Math.max(maximum, distance);
      }
    }

    if (minimum > EPSILON || maximum < -EPSILON) return null;

    const negative = [];
    const positive = [];
    const intersections = [];

    for (const polygon of polygons) {
      const negativePolygon = clipPolygon(polygon, normal, constant, true, intersections);
      const positivePolygon = clipPolygon(polygon, normal, constant, false, intersections);
      if (negativePolygon.length >= 3) negative.push(negativePolygon);
      if (positivePolygon.length >= 3) positive.push(positivePolygon);
    }

    const negativeCap = makeCap(intersections, normal, true);
    const positiveCap = makeCap(intersections, normal, false);
    if (negativeCap.length >= 3) negative.push(negativeCap);
    if (positiveCap.length >= 3) positive.push(positiveCap);

    if (polygonsVolume(negative) < 0.0008 || polygonsVolume(positive) < 0.0008) return null;
    return [negative, positive];
  }

  function createGeometry(polygons) {
    const positions = [];
    const cakeYs = [];

    for (const polygon of polygons) {
      for (let index = 1; index < polygon.length - 1; index += 1) {
        [polygon[0], polygon[index], polygon[index + 1]].forEach((vertex) => {
          positions.push(vertex.p.x, vertex.p.y, vertex.p.z);
          cakeYs.push(vertex.cakeY);
        });
      }
    }

    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('cakeY', new THREE.Float32BufferAttribute(cakeYs, 1));
    geometry.computeVertexNormals();
    geometry.computeBoundingSphere();
    return geometry;
  }

  function createConvexShape(polygons) {
    const bounds = new THREE.Box3();
    for (const polygon of polygons) {
      for (const vertex of polygon) bounds.expandByPoint(vertex.p);
    }
    const size = bounds.getSize(new THREE.Vector3());
    return new CANNON.Box(new CANNON.Vec3(
      Math.max(size.x * 0.5, 0.05),
      Math.max(size.y * 0.5, 0.05),
      Math.max(size.z * 0.5, 0.05)
    ));
  }

  function createPiece(worldPolygons, dynamic) {
    const bounds = new THREE.Box3();
    for (const polygon of worldPolygons) {
      for (const vertex of polygon) bounds.expandByPoint(vertex.p);
    }
    const center = bounds.getCenter(new THREE.Vector3());

    const localPolygons = worldPolygons.map((polygon) => polygon.map((vertex) => ({
      p: vertex.p.clone().sub(center),
      cakeY: vertex.cakeY,
    })));

    const geometry = createGeometry(localPolygons);
    const mesh = new THREE.Mesh(geometry, cakeMaterial);
    mesh.position.copy(center);
    mesh.castShadow = true;
    mesh.receiveShadow = true;

    const shape = createConvexShape(localPolygons);
    const body = new CANNON.Body({
      mass: dynamic ? 1 : 0,
      shape,
      position: new CANNON.Vec3(center.x, center.y, center.z),
    });
    body.material = cakePhysicsMaterial;
    body.linearDamping = dynamic ? 0.32 : 0.22;
    body.angularDamping = dynamic ? 0.38 : 0.32;
    body.allowSleep = true;
    body.sleepSpeedLimit = 0.15;
    body.sleepTimeLimit = 0.8;

    scene.add(mesh);
    world.addBody(body);
    return { mesh, body, localPolygons };
  }

  function removePiece(piece) {
    if (handDrag && handDrag.piece === piece) endHandDrag();
    scene.remove(piece.mesh);
    world.removeBody(piece.body);
    piece.mesh.geometry.dispose();
  }

  function addTable() {
    const tableMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(4.4, 4.4, 0.3, 64),
      new THREE.MeshStandardMaterial({ color: 0x1d332d, roughness: 0.85 })
    );
    tableMesh.position.y = -0.15;
    tableMesh.receiveShadow = true;
    scene.add(tableMesh);

    const tableBody = new CANNON.Body({
      mass: 0,
      shape: new CANNON.Box(new CANNON.Vec3(4.2, 0.5, 4.2)),
      position: new CANNON.Vec3(0, -0.5, 0),
    });
    tableBody.material = tablePhysicsMaterial;
    world.addBody(tableBody);

    const standMesh = new THREE.Mesh(
      new THREE.CylinderGeometry(2.45, 2.55, 0.2, 64),
      new THREE.MeshStandardMaterial({ color: 0xfffdf8, roughness: 0.55 })
    );
    standMesh.position.y = 0.1;
    standMesh.castShadow = true;
    standMesh.receiveShadow = true;
    scene.add(standMesh);

    const standBody = new CANNON.Body({
      mass: 0,
      shape: new CANNON.Box(new CANNON.Vec3(2.35, 0.2, 2.35)),
      position: new CANNON.Vec3(0, 0, 0),
    });
    standBody.material = tablePhysicsMaterial;
    world.addBody(standBody);

    const floorBody = new CANNON.Body({
      mass: 0,
      shape: new CANNON.Box(new CANNON.Vec3(20, 2, 20)),
      position: new CANNON.Vec3(0, -4, 0),
    });
    floorBody.material = tablePhysicsMaterial;
    world.addBody(floorBody);

    const rim = new THREE.Mesh(
      new THREE.TorusGeometry(4.25, 0.06, 8, 64),
      new THREE.MeshStandardMaterial({ color: 0xefc65b, roughness: 0.5 })
    );
    rim.rotation.x = Math.PI / 2;
    rim.position.y = 0.05;
    scene.add(rim);

    [-4.3, 4.3].forEach((x) => {
      const wall = new CANNON.Body({
        mass: 0,
        shape: new CANNON.Box(new CANNON.Vec3(0.1, 1.5, 4.3)),
        position: new CANNON.Vec3(x, 1.5, 0),
      });
      wall.material = tablePhysicsMaterial;
      world.addBody(wall);
    });
    [-4.3, 4.3].forEach((z) => {
      const wall = new CANNON.Body({
        mass: 0,
        shape: new CANNON.Box(new CANNON.Vec3(4.3, 1.5, 0.1)),
        position: new CANNON.Vec3(0, 1.5, z),
      });
      wall.material = tablePhysicsMaterial;
      world.addBody(wall);
    });
  }

  function createSprinkles() {
    const colors = [0xefc65b, 0xf08b78, 0x91bda7, 0xfffdf8];
    for (let index = 0; index < 26; index += 1) {
      const angle = Math.random() * Math.PI * 2;
      const radius = Math.sqrt(Math.random()) * 1.65;
      const x = Math.cos(angle) * radius;
      const z = Math.sin(angle) * radius;
      const y = CAKE_BASE + CAKE_HEIGHT + 0.035;
      const rotation = Math.random() * Math.PI;
      const geometry = new THREE.BoxGeometry(0.07, 0.035, 0.16);
      const material = new THREE.MeshStandardMaterial({
        color: colors[index % colors.length],
        roughness: 0.5,
      });
      const mesh = new THREE.Mesh(geometry, material);
      mesh.position.set(x, y, z);
      mesh.rotation.y = rotation;
      mesh.castShadow = true;
      scene.add(mesh);

      const body = new CANNON.Body({
        mass: 0,
        shape: new CANNON.Box(new CANNON.Vec3(0.045, 0.025, 0.09)),
        position: new CANNON.Vec3(x, y, z),
      });
      body.quaternion.setFromEuler(0, rotation, 0);
      body.material = cakePhysicsMaterial;
      body.linearDamping = 0.2;
      body.angularDamping = 0.3;
      world.addBody(body);
      sprinkles.push({ mesh, body });
    }
  }

  function releaseSprinkles() {
    sprinkles.forEach((sprinkle) => {
      if (sprinkle.body.mass !== 0) return;
      sprinkle.body.mass = 0.15;
      sprinkle.body.type = CANNON.Body.DYNAMIC;
      sprinkle.body.updateMassProperties();
      sprinkle.body.wakeUp();
      sprinkle.body.velocity.set(
        (Math.random() - 0.5) * 0.8,
        0.4 + Math.random() * 0.5,
        (Math.random() - 0.5) * 0.8
      );
      sprinkle.body.angularVelocity.set(
        (Math.random() - 0.5) * 3,
        (Math.random() - 0.5) * 3,
        (Math.random() - 0.5) * 3
      );
    });
  }

  function endHandDrag() {
    if (!handDrag) return;
    world.removeConstraint(handDrag.constraint);
    world.removeBody(handDrag.anchor);
    handDrag.piece.body.wakeUp();
    handDrag = null;
    canvas.classList.remove('is-dragging');
  }

  function cancelActivePointer() {
    if (activePointer && canvas.hasPointerCapture && canvas.hasPointerCapture(activePointer.id)) {
      canvas.releasePointerCapture(activePointer.id);
    }
    activePointer = null;
    endHandDrag();
  }

  function setTool(nextTool) {
    if (!TOOL_HINTS[nextTool]) return;
    cancelActivePointer();
    tool = nextTool;
    canvas.dataset.tool = tool;
    toolButtons.forEach((button) => {
      const selected = button.dataset.cakeTool === tool;
      button.classList.toggle('is-active', selected);
      button.setAttribute('aria-pressed', String(selected));
    });
    hint.textContent = TOOL_HINTS[tool];
  }

  function getPlanePointOnPlane(clientX, clientY, plane) {
    updateRay(clientX, clientY);
    const point = new THREE.Vector3();
    return raycaster.ray.intersectPlane(plane, point) ? point : null;
  }

  function beginHandDrag(hit) {
    const piece = pieces.find((candidate) => candidate.mesh === hit.object);
    if (!piece) return false;

    const body = piece.body;
    if (body.mass === 0) {
      body.mass = 4;
      body.type = CANNON.Body.DYNAMIC;
      body.updateMassProperties();
    }
    body.allowSleep = true;
    body.wakeUp();

    const center = new THREE.Vector3(body.position.x, body.position.y, body.position.z);
    const normal = camera.getWorldDirection(new THREE.Vector3()).negate();
    const plane = new THREE.Plane().setFromNormalAndCoplanarPoint(normal, center);
    const start = getPlanePointOnPlane(activePointer.startX, activePointer.startY, plane) || center.clone();
    const anchor = new CANNON.Body({
      mass: 0,
      position: new CANNON.Vec3(center.x, center.y, center.z),
    });
    world.addBody(anchor);
    const constraint = new CANNON.PointToPointConstraint(
      body,
      new CANNON.Vec3(0, 0, 0),
      anchor,
      new CANNON.Vec3(0, 0, 0),
      1000000
    );
    world.addConstraint(constraint);
    handDrag = {
      piece,
      anchor,
      constraint,
      plane,
      offset: center.clone().sub(start),
    };
    canvas.classList.add('is-dragging');
    return true;
  }

  function moveHandDrag(event) {
    if (!handDrag) return;
    const point = getPlanePointOnPlane(event.clientX, event.clientY, handDrag.plane);
    if (!point) return;

    const target = point.add(handDrag.offset);
    target.x = THREE.MathUtils.clamp(target.x, -3.8, 3.8);
    target.y = THREE.MathUtils.clamp(target.y, 0.65, 4.5);
    target.z = THREE.MathUtils.clamp(target.z, -3.8, 3.8);
    handDrag.anchor.position.set(target.x, target.y, target.z);
    handDrag.anchor.aabbNeedsUpdate = true;
    handDrag.piece.body.wakeUp();
  }

  function resetGame() {
    pieces.forEach(removePiece);
    pieces = [];

    sprinkles.forEach((sprinkle) => {
      scene.remove(sprinkle.mesh);
      world.removeBody(sprinkle.body);
      sprinkle.mesh.geometry.dispose();
      sprinkle.mesh.material.dispose();
    });
    sprinkles = [];

    cutCount = 0;
    cancelActivePointer();
    status.textContent = 'Gâteau entier';
    hint.textContent = TOOL_HINTS[tool];

    const piece = createPiece(createInitialCake(), false);
    pieces.push(piece);
    createSprinkles();
    renderer.render(scene, camera);
  }

  function cutCake(normal, constant) {
    const cuts = [];
    for (const piece of pieces.slice()) {
      piece.mesh.updateMatrixWorld(true);
      const worldPolygons = piece.localPolygons.map((polygon) => polygon.map((vertex) => ({
        p: vertex.p.clone().applyMatrix4(piece.mesh.matrixWorld),
        cakeY: vertex.cakeY,
      })));
      const result = clipPiece(worldPolygons, normal, constant);
      if (result) cuts.push({ piece, negative: result[0], positive: result[1] });
    }

    if (!cuts.length) return 0;

    let cutPieces = 0;
    for (const cut of cuts) {
      const negativePiece = createPiece(cut.negative, true);
      const positivePiece = createPiece(cut.positive, true);

      removePiece(cut.piece);
      const pieceIndex = pieces.indexOf(cut.piece);
      if (pieceIndex >= 0) pieces.splice(pieceIndex, 1);
      pieces.push(negativePiece, positivePiece);

      negativePiece.body.velocity.set(-normal.x * 0.3, 0.12, -normal.z * 0.3);
      positivePiece.body.velocity.set(normal.x * 0.3, 0.12, normal.z * 0.3);
      const separation = 0.05;
      negativePiece.body.position.x -= normal.x * separation;
      negativePiece.body.position.y -= normal.y * separation;
      negativePiece.body.position.z -= normal.z * separation;
      positivePiece.body.position.x += normal.x * separation;
      positivePiece.body.position.y += normal.y * separation;
      positivePiece.body.position.z += normal.z * separation;
      negativePiece.mesh.position.copy(negativePiece.body.position);
      positivePiece.mesh.position.copy(positivePiece.body.position);
      negativePiece.body.wakeUp();
      positivePiece.body.wakeUp();
      negativePiece.body.angularVelocity.set(
        (Math.random() - 0.5) * 0.8,
        (Math.random() - 0.5) * 0.8,
        (Math.random() - 0.5) * 0.8
      );
      positivePiece.body.angularVelocity.set(
        (Math.random() - 0.5) * 0.8,
        (Math.random() - 0.5) * 0.8,
        (Math.random() - 0.5) * 0.8
      );
      cutPieces += 1;
    }

    if (cutPieces > 0) {
      cutCount += 1;
      releaseSprinkles();
      status.textContent = `${cutCount} coupe${cutCount > 1 ? 's' : ''} · ${pieces.length} morceau${pieces.length > 1 ? 'x' : ''}`;
      hint.textContent = 'Glissez encore pour couper différemment';
    }

    return cutPieces;
  }

  function handleDeviceOrientation(event) {
    if (event.beta === null && event.gamma === null) return;
    const beta = Number.isFinite(event.beta) ? event.beta : 0;
    const gamma = Number.isFinite(event.gamma) ? event.gamma : 0;
    const screenAngle = window.screen && window.screen.orientation && Number.isFinite(window.screen.orientation.angle)
      ? window.screen.orientation.angle
      : (Number.isFinite(window.orientation) ? window.orientation : 0);
    const normalizedAngle = ((screenAngle % 360) + 360) % 360;
    let horizontalTilt = gamma;
    let verticalTilt = beta;
    if (normalizedAngle === 90) {
      horizontalTilt = beta;
      verticalTilt = -gamma;
    } else if (normalizedAngle === 180) {
      horizontalTilt = -gamma;
      verticalTilt = -beta;
    } else if (normalizedAngle === 270) {
      horizontalTilt = -beta;
      verticalTilt = gamma;
    }
    orientationTarget.x = THREE.MathUtils.clamp(horizontalTilt, -35, 35) / 35;
    orientationTarget.y = THREE.MathUtils.clamp(verticalTilt, -35, 35) / 35;
  }

  function enableDeviceOrientation() {
    if (orientationListening || orientationPermissionRequested) return;
    const OrientationEvent = window.DeviceOrientationEvent;
    if (!OrientationEvent) return;

    if (typeof OrientationEvent.requestPermission === 'function') {
      orientationPermissionRequested = true;
      OrientationEvent.requestPermission()
        .then((response) => {
          if (response !== 'granted') {
            orientationPermissionRequested = false;
            return;
          }
          window.addEventListener('deviceorientation', handleDeviceOrientation);
          orientationListening = true;
        })
        .catch(() => {
          orientationPermissionRequested = false;
        });
      return;
    }

    window.addEventListener('deviceorientation', handleDeviceOrientation);
    orientationListening = true;
  }

  function updateCameraFromOrientation() {
    orientationCurrent.x += (orientationTarget.x - orientationCurrent.x) * 0.08;
    orientationCurrent.y += (orientationTarget.y - orientationCurrent.y) * 0.08;
    const yaw = orientationCurrent.x * 0.5;
    camera.position.set(
      Math.sin(yaw) * 9.2,
      4.4 + orientationCurrent.y * 1.4,
      Math.cos(yaw) * 9.2
    );
    camera.lookAt(0, 1, 0);
    camera.updateMatrixWorld(true);
  }

  function updateTiltPhysics() {
    const yaw = orientationCurrent.x * 0.5;
    const lateralGravity = orientationCurrent.x * 5.5;
    const tilted = Math.abs(orientationCurrent.x) >= 0.12;
    world.gravity.set(
      Math.cos(yaw) * lateralGravity,
      -9.82,
      -Math.sin(yaw) * lateralGravity
    );

    if (cakeTableContactMaterial) {
      cakeTableContactMaterial.friction = tilted ? 0.001 : 0.35;
    }
    if (cakeCakeContactMaterial) {
      cakeCakeContactMaterial.friction = tilted ? 0.001 : 0.25;
    }
    if (!tilted) {
      pieces.forEach((piece) => {
        piece.body.linearDamping = piece.body.mass === 0 ? 0.22 : 0.32;
      });
      return;
    }

    pieces.forEach((piece) => {
      const body = piece.body;
      if (body.mass === 0) {
        body.mass = 4;
        body.type = CANNON.Body.DYNAMIC;
        body.updateMassProperties();
      }
      body.linearDamping = 0.08;
      body.wakeUp();
    });
    releaseSprinkles();
  }

  function updateRay(clientX, clientY) {
    const rect = canvas.getBoundingClientRect();
    pointer.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    pointer.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    raycaster.setFromCamera(pointer, camera);
  }

  function getCakeHit(clientX, clientY) {
    scene.updateMatrixWorld(true);
    updateRay(clientX, clientY);
    const hits = raycaster.intersectObjects(pieces.map((piece) => piece.mesh), false);
    return hits.length ? hits[0] : null;
  }

  function getPlanePoint(clientX, clientY) {
    updateRay(clientX, clientY);
    const point = new THREE.Vector3();
    return raycaster.ray.intersectPlane(cuttingPlane, point) ? point : null;
  }

  function getCutMidpoint(startPlane, direction, hitPoint) {
    if (hitPoint) {
      const point = hitPoint.clone();
      point.y = CUT_HEIGHT;
      return point;
    }

    let midpoint = null;
    let bestDistance = Infinity;
    for (const piece of pieces) {
      const body = piece.body;
      const center = new THREE.Vector3(body.position.x, CUT_HEIGHT, body.position.z);
      let candidate = center.clone();
      if (startPlane && direction && direction.lengthSq() > EPSILON) {
        const toCenter = center.clone().sub(startPlane);
        toCenter.y = 0;
        const amount = THREE.MathUtils.clamp(
          toCenter.dot(direction) / direction.lengthSq(),
          0,
          1
        );
        candidate = startPlane.clone().add(direction.clone().multiplyScalar(amount));
      }
      candidate.y = CUT_HEIGHT;
      const distance = candidate.distanceToSquared(center);
      if (distance < bestDistance) {
        bestDistance = distance;
        midpoint = center.clone();
      }
    }
    return midpoint || new THREE.Vector3(0, CUT_HEIGHT, 0);
  }

  function cutFromGesture(startX, startY, endX, endY, hitPoint) {
    camera.updateMatrixWorld(true);
    const startPlane = getPlanePoint(startX, startY);
    const endPlane = getPlanePoint(endX, endY);
    const endHit = getCakeHit(endX, endY);
    const cutHit = hitPoint || (endHit ? endHit.point : null);
    let direction = null;

    if (startPlane && endPlane) {
      direction = endPlane.clone().sub(startPlane);
      direction.y = 0;
    }
    if (!direction || direction.length() < 0.12) {
      direction = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0);
      direction.y = 0;
    }

    direction.normalize();
    const midpoint = getCutMidpoint(startPlane, direction, cutHit);
    const normal = new THREE.Vector3(direction.z, 0, -direction.x).normalize();
    const constant = -normal.dot(midpoint);
    return cutCake(normal, constant);
  }

  function handleCutMove(event) {
    if (!activePointer || activePointer.mode !== 'cut') return;
    const dx = event.clientX - activePointer.lastX;
    const dy = event.clientY - activePointer.lastY;
    const distance = Math.hypot(dx, dy);
    if (distance < 4) return;

    const direction = { x: dx / distance, y: dy / distance };
    const previous = activePointer.lastMoveDirection;
    const turned = previous && previous.x * direction.x + previous.y * direction.y < 0.94;
    activePointer.lastX = event.clientX;
    activePointer.lastY = event.clientY;
    activePointer.lastMoveDirection = direction;

    const cutDistance = Math.hypot(
      event.clientX - activePointer.lastCutX,
      event.clientY - activePointer.lastCutY
    );
    if ((activePointer.hasCut && !turned) || cutDistance < 12) return;
    const result = cutFromGesture(
      activePointer.lastCutX,
      activePointer.lastCutY,
      event.clientX,
      event.clientY,
      activePointer.hasCut ? null : activePointer.hitPoint
    );
    if (result > 0) {
      activePointer.lastCutX = event.clientX;
      activePointer.lastCutY = event.clientY;
      activePointer.hasCut = true;
    }
  }

  function finishPointer(event, cancelled) {
    if (!activePointer || activePointer.id !== event.pointerId) return;
    event.preventDefault();

    const mode = activePointer.mode;
    let cutPieces = 0;
    if (mode === 'hand') {
      endHandDrag();
    } else if (!cancelled) {
      const finalDistance = Math.hypot(
        event.clientX - activePointer.lastCutX,
        event.clientY - activePointer.lastCutY
      );
      if (!activePointer.hasCut || finalDistance > 8) {
        const startX = activePointer.hasCut ? activePointer.lastCutX : activePointer.startX;
        const startY = activePointer.hasCut ? activePointer.lastCutY : activePointer.startY;
        const hitPoint = activePointer.hasCut ? null : activePointer.hitPoint;
        cutPieces = cutFromGesture(startX, startY, event.clientX, event.clientY, hitPoint);
        if (cutPieces === 0) hint.textContent = 'Glissez à travers le gâteau pour le couper';
      }
    }

    activePointer = null;
    if (canvas.hasPointerCapture && canvas.hasPointerCapture(event.pointerId)) {
      canvas.releasePointerCapture(event.pointerId);
    }
    canvas.classList.remove('is-dragging');
    if (cancelled || mode === 'hand') hint.textContent = TOOL_HINTS[tool];
  }

  function bindEvents() {
    canvas.addEventListener('pointerdown', (event) => {
      if (event.pointerType === 'mouse' && event.button !== 0) return;
      if (activePointer) return;
      enableDeviceOrientation();
      const hit = getCakeHit(event.clientX, event.clientY);
      if (tool === 'hand' && !hit) return;

      event.preventDefault();
      activePointer = {
        id: event.pointerId,
        mode: tool,
        startX: event.clientX,
        startY: event.clientY,
        lastX: event.clientX,
        lastY: event.clientY,
        lastCutX: event.clientX,
        lastCutY: event.clientY,
        lastMoveDirection: null,
        hasCut: false,
        hitPoint: hit ? hit.point.clone() : null,
      };
      if (tool === 'hand') {
        if (!beginHandDrag(hit)) {
          activePointer = null;
          return;
        }
        hint.textContent = 'Déplacez le morceau !';
      } else {
        hint.textContent = 'Relâchez pour couper !';
      }
      if (canvas.setPointerCapture) {
        try {
          canvas.setPointerCapture(event.pointerId);
        } catch (error) {
          // Some embedded browsers do not expose an active pointer to capture.
        }
      }
    });

    canvas.addEventListener('pointermove', (event) => {
      if (!activePointer || activePointer.id !== event.pointerId) return;
      event.preventDefault();
      if (activePointer.mode === 'hand') moveHandDrag(event);
      else handleCutMove(event);
    });
    canvas.addEventListener('pointerup', (event) => finishPointer(event, false));
    canvas.addEventListener('pointercancel', (event) => finishPointer(event, true));
    toolButtons.forEach((button) => {
      button.addEventListener('click', () => {
        enableDeviceOrientation();
        setTool(button.dataset.cakeTool);
      });
    });
    resetButton.addEventListener('click', () => {
      enableDeviceOrientation();
      resetGame();
    });
  }

  function resize() {
    if (!renderer || !camera) return;
    const rect = canvas.parentElement.getBoundingClientRect();
    const width = Math.max(1, rect.width);
    const height = Math.max(1, rect.height);
    renderer.setSize(width, height, false);
    camera.aspect = width / height;
    camera.updateProjectionMatrix();
    renderer.render(scene, camera);
  }

  function animate(time) {
    if (!running) return;
    requestAnimationFrame(animate);
    const delta = Math.min((time - lastTime) / 1000 || 1 / 60, 0.05);
    lastTime = time;
    updateCameraFromOrientation();
    updateTiltPhysics();
    world.step(1 / 60, delta, 3);
    const damping = Math.pow(0.998, delta * 60);

    pieces.forEach((piece) => {
      piece.body.velocity.scale(damping, piece.body.velocity);
      piece.body.angularVelocity.scale(damping, piece.body.angularVelocity);
      piece.mesh.position.copy(piece.body.position);
      piece.mesh.quaternion.copy(piece.body.quaternion);
    });
    sprinkles.forEach((sprinkle) => {
      sprinkle.mesh.position.copy(sprinkle.body.position);
      sprinkle.mesh.quaternion.copy(sprinkle.body.quaternion);
    });
    renderer.render(scene, camera);
  }

  function startWhenVisible() {
    if ('IntersectionObserver' in window) {
      const observer = new IntersectionObserver((entries) => {
        const visible = entries[0].isIntersecting;
        if (visible && !running) {
          running = true;
          lastTime = performance.now();
          requestAnimationFrame(animate);
        } else if (!visible) {
          running = false;
        }
      }, { threshold: 0.05 });
      observer.observe(section);
    } else {
      running = true;
      requestAnimationFrame(animate);
    }
  }

  function init() {
    renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    renderer.outputEncoding = THREE.sRGBEncoding;
    renderer.shadowMap.enabled = true;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(38, 1, 0.1, 100);
    camera.position.set(0, 4.4, 9.2);
    camera.lookAt(0, 1, 0);

    scene.add(new THREE.HemisphereLight(0xfff4df, 0x1d332d, 1.15));
    const keyLight = new THREE.DirectionalLight(0xffffff, 1.25);
    keyLight.position.set(4, 8, 6);
    keyLight.castShadow = true;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -6;
    keyLight.shadow.camera.right = 6;
    keyLight.shadow.camera.top = 6;
    keyLight.shadow.camera.bottom = -6;
    scene.add(keyLight);
    const fillLight = new THREE.DirectionalLight(0xf08b78, 0.45);
    fillLight.position.set(-5, 3, -4);
    scene.add(fillLight);

    world = new CANNON.World();
    world.gravity.set(0, -9.82, 0);
    world.broadphase = new CANNON.NaiveBroadphase();
    world.solver.iterations = 12;
    cakeTableContactMaterial = new CANNON.ContactMaterial(cakePhysicsMaterial, tablePhysicsMaterial, {
      friction: 0.35,
      restitution: 0.05,
    });
    cakeCakeContactMaterial = new CANNON.ContactMaterial(cakePhysicsMaterial, cakePhysicsMaterial, {
      friction: 0.25,
      restitution: 0.12,
    });
    world.addContactMaterial(cakeTableContactMaterial);
    world.addContactMaterial(cakeCakeContactMaterial);

    addTable();
    resetGame();
    bindEvents();
    if (
      typeof window.DeviceOrientationEvent !== 'undefined' &&
      typeof window.DeviceOrientationEvent.requestPermission !== 'function'
    ) {
      enableDeviceOrientation();
    }
    resize();
    window.addEventListener('resize', resize);
    if ('ResizeObserver' in window) {
      const resizeObserver = new ResizeObserver(resize);
      resizeObserver.observe(canvas.parentElement);
    }
    startWhenVisible();
  }

  try {
    init();
  } catch (error) {
    console.error('Initialisation du jeu du gâteau impossible :', error);
    showFallback('Le jeu 3D nécessite un navigateur compatible avec WebGL.');
  }
})();
