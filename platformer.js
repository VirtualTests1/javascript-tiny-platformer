(function() { // module pattern

  //-------------------------------------------------------------------------
  // POLYFILLS
  //-------------------------------------------------------------------------
  
  if (!window.requestAnimationFrame) { // http://paulirish.com/2011/requestanimationframe-for-smart-animating/
    window.requestAnimationFrame = window.webkitRequestAnimationFrame || 
                                   window.mozRequestAnimationFrame    || 
                                   window.oRequestAnimationFrame      || 
                                   window.msRequestAnimationFrame     || 
                                   function(callback, element) {
                                     window.setTimeout(callback, 1000 / 60);
                                   }
  }

  //-------------------------------------------------------------------------
  // UTILITIES
  //-------------------------------------------------------------------------
  
  function timestamp() {
    return window.performance && window.performance.now ? window.performance.now() : new Date().getTime();
  }
  
  function bound(x, min, max) {
    return Math.max(min, Math.min(max, x));
  }

  function get(url, onsuccess) {
    var request = new XMLHttpRequest();
    request.onreadystatechange = function() {
      if ((request.readyState == 4) && (request.status == 200))
        onsuccess(request);
    }
    request.open("GET", url, true);
    request.send();
  }

  function overlap(x1, y1, w1, h1, x2, y2, w2, h2) {
    return !(((x1 + w1 - 1) < x2) ||
             ((x2 + w2 - 1) < x1) ||
             ((y1 + h1 - 1) < y2) ||
             ((y2 + h2 - 1) < y1))
  }
  
  function rand(min, max) {
    return Math.floor(Math.random() * (max - min + 1)) + min;
  }

  function randFloat(min, max) {
    return Math.random() * (max - min) + min;
  }
  
  //-------------------------------------------------------------------------
  // GAME CONSTANTS AND VARIABLES
  //-------------------------------------------------------------------------
  
  var MAP      = { tw: 64, th: 48 },
      TILE     = 32,
      METER    = TILE,
      GRAVITY  = 9.8 * 6,
      MAXDX    = 15,
      MAXDY    = 60,
      ACCEL    = 1/2,
      FRICTION = 1/6,
      IMPULSE  = 1500,
      COLOR    = { BLACK: '#000000', YELLOW: '#ECD078', BRICK: '#D95B43', PINK: '#C02942', PURPLE: '#542437', GREY: '#333', SLATE: '#53777A', GOLD: 'gold', WHITE: '#FFFFFF' },
      COLORS   = [ COLOR.YELLOW, COLOR.BRICK, COLOR.PINK, COLOR.PURPLE, COLOR.GREY ],
      KEY      = { SPACE: 32, LEFT: 37, UP: 38, RIGHT: 39, DOWN: 40 };
      
  var fps      = 60,
      step     = 1/fps,
      canvas   = document.getElementById('canvas'),
      ctx      = canvas.getContext('2d'),
      width    = canvas.width  = MAP.tw * TILE,
      height   = canvas.height = MAP.th * TILE,
      player   = {},
      monsters = [],
      treasure = [],
      cells    = [],
      scorePopups = [],
      
      // 游戏状态变量
      gameState = {
        level: 1,
        totalScore: 0,
        levelScore: 0,
        targetScore: 0,
        monstersKilled: 0,
        totalMonsters: 0,
        isPaused: false,
        levelTransition: false
      };
  
  var t2p      = function(t)     { return t*TILE;                  },
      p2t      = function(p)     { return Math.floor(p/TILE);      },
      cell     = function(x,y)   { return tcell(p2t(x),p2t(y));    },
      tcell    = function(tx,ty) { return cells[tx + (ty*MAP.tw)]; };
  
  
  //-------------------------------------------------------------------------
  // PROCEDURAL LEVEL GENERATION
  //-------------------------------------------------------------------------
  
  function generateLevel(level) {
    cells = [];
    monsters = [];
    treasure = [];
    scorePopups = [];
    
    // 初始化空地图
    for (var i = 0; i < MAP.tw * MAP.th; i++) {
      cells[i] = 0;
    }
    
    // 难度参数
    var difficulty = Math.min(level, 20);
    var platformCount = 8 + difficulty * 2;
    var monsterCount = 3 + Math.floor(difficulty * 1.5);
    var treasureCount = 5 + difficulty;
    var platformMinLength = Math.max(3, 8 - Math.floor(difficulty / 3));
    var platformMaxLength = Math.max(5, 12 - Math.floor(difficulty / 2));
    var verticalGap = Math.max(3, 6 - Math.floor(difficulty / 4));
    var targetBase = 50 + level * 30;
    
    // 设置目标分数
    gameState.targetScore = targetBase + rand(0, level * 20);
    gameState.levelScore = 0;
    gameState.monstersKilled = 0;
    gameState.totalMonsters = monsterCount;
    
    // 生成平台 - 使用分层方法确保可访问性
    var platforms = [];
    var usedPositions = {};
    
    // 边界墙（左右两侧）
    for (var y = 0; y < MAP.th; y++) {
      cells[0 + y * MAP.tw] = 5;
      cells[(MAP.tw - 1) + y * MAP.tw] = 5;
    }
    
    // 底部地面
    for (var x = 1; x < MAP.tw - 1; x++) {
      cells[x + (MAP.th - 1) * MAP.tw] = rand(1, 4);
      cells[x + (MAP.th - 2) * MAP.tw] = rand(1, 4);
    }
    
    // 玩家起始位置（左下角安全区域）
    var playerStartX = 3;
    var playerStartY = MAP.th - 4;
    
    // 标记玩家起始区域为已使用
    for (var py = playerStartY - 2; py <= playerStartY; py++) {
      for (var px = playerStartX - 1; px <= playerStartX + 2; px++) {
        if (px >= 0 && px < MAP.tw && py >= 0 && py < MAP.th) {
          usedPositions[px + ',' + py] = true;
        }
      }
    }
    
    // 从底部向上生成平台层
    var layers = Math.floor(platformCount / 3) + 1;
    var platformsPerLayer = Math.ceil(platformCount / layers);
    
    for (var layer = 0; layer < layers; layer++) {
      var layerY = MAP.th - 4 - layer * verticalGap - rand(0, 1);
      layerY = Math.max(3, layerY);
      
      var layerPlatforms = [];
      var attempts = 0;
      
      while (layerPlatforms.length < platformsPerLayer && attempts < 50) {
        var platLength = rand(platformMinLength, platformMaxLength);
        var platX = rand(2, MAP.tw - platLength - 2);
        var platY = layerY + rand(-1, 1);
        platY = Math.max(2, Math.min(MAP.th - 3, platY));
        
        // 检查是否与现有平台重叠
        var valid = true;
        for (var checkX = platX - 1; checkX < platX + platLength + 1; checkX++) {
          for (var checkY = platY - 1; checkY <= platY + 1; checkY++) {
            if (usedPositions[checkX + ',' + checkY]) {
              valid = false;
              break;
            }
          }
          if (!valid) break;
        }
        
        if (valid) {
          // 确保有跳跃路径 - 至少一侧有空间
          var leftSpace = platX > 3;
          var rightSpace = (platX + platLength) < MAP.tw - 4;
          
          if (leftSpace || rightSpace) {
            var platform = {
              x: platX,
              y: platY,
              length: platLength,
              color: rand(1, 4)
            };
            layerPlatforms.push(platform);
            platforms.push(platform);
            
            // 标记为已使用
            for (var px = platX; px < platX + platLength; px++) {
              usedPositions[px + ',' + platY] = true;
              cells[px + platY * MAP.tw] = platform.color;
            }
          }
        }
        attempts++;
      }
    }
    
    // 添加额外的连接平台以确保可达性
    var connectAttempts = 0;
    while (connectAttempts < 10) {
      var connX = rand(4, MAP.tw - 8);
      var connY = rand(4, MAP.th - 6);
      var connLength = rand(3, 5);
      
      if (!usedPositions[connX + ',' + connY]) {
        var connPlatform = {
          x: connX,
          y: connY,
          length: connLength,
          color: rand(1, 4)
        };
        platforms.push(connPlatform);
        
        for (var px = connX; px < connX + connLength; px++) {
          if (px >= 0 && px < MAP.tw) {
            cells[px + connY * MAP.tw] = connPlatform.color;
          }
        }
      }
      connectAttempts++;
    }
    
    // 生成怪物 - 只放在平台上
    var placedMonsters = 0;
    var monsterAttempts = 0;
    
    while (placedMonsters < monsterCount && monsterAttempts < 100) {
      // 选择一个随机平台
      if (platforms.length > 0) {
        var platform = platforms[rand(0, platforms.length - 1)];
        var monsterX = platform.x + rand(0, platform.length - 1);
        var monsterY = platform.y - 1;
        
        // 检查是否在玩家起始区域附近
        var tooCloseToStart = Math.abs(monsterX - playerStartX) < 4 && Math.abs(monsterY - playerStartY) < 4;
        
        if (!tooCloseToStart && monsterY > 0 && monsterY < MAP.th - 2) {
          monsters.push(setupEntity({
            x: t2p(monsterX),
            y: t2p(monsterY),
            type: 'monster',
            properties: {
              maxdx: rand(4, 8 + difficulty),
              left: Math.random() > 0.5,
              right: Math.random() <= 0.5
            }
          }));
          placedMonsters++;
        }
      }
      monsterAttempts++;
    }
    
    // 生成宝藏 - 放在平台上或空中
    var placedTreasure = 0;
    var treasureAttempts = 0;
    
    while (placedTreasure < treasureCount && treasureAttempts < 100) {
      var treasureX, treasureY;
      
      if (Math.random() > 0.5 && platforms.length > 0) {
        // 放在平台上
        var plat = platforms[rand(0, platforms.length - 1)];
        treasureX = plat.x + rand(0, plat.length - 1);
        treasureY = plat.y - 1;
      } else {
        // 放在空中（需要有平台可以跳上去）
        treasureX = rand(3, MAP.tw - 4);
        treasureY = rand(3, MAP.th - 5);
      }
      
      // 检查是否有效位置
      var validTreasurePos = true;
      
      // 检查下方是否有平台（至少在某个范围内）
      var hasPlatformBelow = false;
      for (var checkY = treasureY + 1; checkY < Math.min(treasureY + 6, MAP.th - 1); checkY++) {
        if (cells[treasureX + checkY * MAP.tw] > 0) {
          hasPlatformBelow = true;
          break;
        }
      }
      
      if (!hasPlatformBelow) validTreasurePos = false;
      
      // 检查是否与怪物重叠
      for (var m = 0; m < monsters.length; m++) {
        if (p2t(monsters[m].x) == treasureX && p2t(monsters[m].y) == treasureY) {
          validTreasurePos = false;
          break;
        }
      }
      
      if (validTreasurePos) {
        treasure.push(setupEntity({
          x: t2p(treasureX),
          y: t2p(treasureY),
          type: 'treasure',
          properties: {}
        }));
        placedTreasure++;
      }
      treasureAttempts++;
    }
    
    // 设置玩家
    player = setupEntity({
      x: t2p(playerStartX),
      y: t2p(playerStartY),
      type: 'player',
      properties: {}
    });
    player.killed = player.collected = 0;
  }
  
  //-------------------------------------------------------------------------
  // UPDATE LOOP
  //-------------------------------------------------------------------------

  function onkey(ev, key, down) {
    switch(key) {
      case KEY.LEFT:  player.left  = down; ev.preventDefault(); return false;
      case KEY.RIGHT: player.right = down; ev.preventDefault(); return false;
      case KEY.SPACE: player.jump  = down; ev.preventDefault(); return false;
    }
  }
  
  function update(dt) {
    if (gameState.levelTransition) return;
    
    updatePlayer(dt);
    updateMonsters(dt);
    updateScorePopups(dt);
    checkTreasure();
    checkLevelComplete();
  }

  function updatePlayer(dt) {
    updateEntity(player, dt);
  }

  function updateMonsters(dt) {
    var n, max;
    for(n = 0, max = monsters.length ; n < max ; n++)
      updateMonster(monsters[n], dt);
  }

  function updateMonster(monster, dt) {
    if (!monster.dead) {
      updateEntity(monster, dt);
      if (overlap(player.x, player.y, TILE, TILE, monster.x, monster.y, TILE, TILE)) {
        if ((player.dy > 0) && (monster.y - player.y > TILE/2))
          killMonster(monster);
        else
          killPlayer(player);
      }
    }
  }

  function checkTreasure() {
    var n, max, t;
    for(n = 0, max = treasure.length ; n < max ; n++) {
      t = treasure[n];
      if (!t.collected && overlap(player.x, player.y, TILE, TILE, t.x, t.y, TILE, TILE))
        collectTreasure(t);
    }
  }

  function killMonster(monster) {
    player.killed++;
    monster.dead = true;
    gameState.monstersKilled++;
    
    // 添加分数 (1-5分)
    var points = rand(1, 5);
    gameState.levelScore += points;
    gameState.totalScore += points;
    
    // 创建分数弹出效果
    scorePopups.push({
      x: monster.x + TILE/2,
      y: monster.y,
      points: points,
      life: 1.0,
      vy: -50
    });
  }

  function killPlayer(player) {
    player.x = player.start.x;
    player.y = player.start.y;
    player.dx = player.dy = 0;
  }

  function collectTreasure(t) {
    player.collected++;
    t.collected = true;
    
    // 宝藏也给分
    var points = rand(2, 5);
    gameState.levelScore += points;
    gameState.totalScore += points;
    
    scorePopups.push({
      x: t.x + TILE/2,
      y: t.y,
      points: points,
      life: 1.0,
      vy: -50
    });
  }

  function updateScorePopups(dt) {
    for (var i = scorePopups.length - 1; i >= 0; i--) {
      var popup = scorePopups[i];
      popup.y += popup.vy * dt;
      popup.life -= dt * 1.5;
      
      if (popup.life <= 0) {
        scorePopups.splice(i, 1);
      }
    }
  }
  
  function checkLevelComplete() {
    // 检查是否达到目标分数或消灭所有怪物
    var allMonstersDead = gameState.monstersKilled >= gameState.totalMonsters;
    var targetReached = gameState.levelScore >= gameState.targetScore;
    
    if ((allMonstersDead || targetReached) && !gameState.levelTransition) {
      levelComplete();
    }
  }
  
  function levelComplete() {
    gameState.levelTransition = true;
    gameState.level++;
    
    // 短暂延迟后生成新关卡
    setTimeout(function() {
      generateLevel(gameState.level);
      gameState.levelTransition = false;
    }, 1500);
  }

  function updateEntity(entity, dt) {
    var wasleft    = entity.dx  < 0,
        wasright   = entity.dx  > 0,
        falling    = entity.falling,
        friction   = entity.friction * (falling ? 0.5 : 1),
        accel      = entity.accel    * (falling ? 0.5 : 1);
  
    entity.ddx = 0;
    entity.ddy = entity.gravity;
  
    if (entity.left)
      entity.ddx = entity.ddx - accel;
    else if (wasleft)
      entity.ddx = entity.ddx + friction;
  
    if (entity.right)
      entity.ddx = entity.ddx + accel;
    else if (wasright)
      entity.ddx = entity.ddx - friction;
  
    if (entity.jump && !entity.jumping && !falling) {
      entity.ddy = entity.ddy - entity.impulse;
      entity.jumping = true;
    }
  
    entity.x  = entity.x  + (dt * entity.dx);
    entity.y  = entity.y  + (dt * entity.dy);
    entity.dx = bound(entity.dx + (dt * entity.ddx), -entity.maxdx, entity.maxdx);
    entity.dy = bound(entity.dy + (dt * entity.ddy), -entity.maxdy, entity.maxdy);
  
    if ((wasleft  && (entity.dx > 0)) ||
        (wasright && (entity.dx < 0))) {
      entity.dx = 0;
    }
  
    var tx        = p2t(entity.x),
        ty        = p2t(entity.y),
        nx        = entity.x%TILE,
        ny        = entity.y%TILE,
        cell      = tcell(tx,     ty),
        cellright = tcell(tx + 1, ty),
        celldown  = tcell(tx,     ty + 1),
        celldiag  = tcell(tx + 1, ty + 1);
  
    if (entity.dy > 0) {
      if ((celldown && !cell) ||
          (celldiag && !cellright && nx)) {
        entity.y = t2p(ty);
        entity.dy = 0;
        entity.falling = false;
        entity.jumping = false;
        ny = 0;
      }
    }
    else if (entity.dy < 0) {
      if ((cell      && !celldown) ||
          (cellright && !celldiag && nx)) {
        entity.y = t2p(ty + 1);
        entity.dy = 0;
        cell      = celldown;
        cellright = celldiag;
        ny        = 0;
      }
    }
  
    if (entity.dx > 0) {
      if ((cellright && !cell) ||
          (celldiag  && !celldown && ny)) {
        entity.x = t2p(tx);
        entity.dx = 0;
      }
    }
    else if (entity.dx < 0) {
      if ((cell     && !cellright) ||
          (celldown && !celldiag && ny)) {
        entity.x = t2p(tx + 1);
        entity.dx = 0;
      }
    }

    if (entity.monster) {
      if (entity.left && (cell || !celldown)) {
        entity.left = false;
        entity.right = true;
      }      
      else if (entity.right && (cellright || !celldiag)) {
        entity.right = false;
        entity.left  = true;
      }
    }
  
    entity.falling = ! (celldown || (nx && celldiag));
  
  }

  //-------------------------------------------------------------------------
  // RENDERING
  //-------------------------------------------------------------------------
  
  function render(ctx, frame, dt) {
    ctx.clearRect(0, 0, width, height);
    renderMap(ctx);
    renderTreasure(ctx, frame);
    renderPlayer(ctx, dt);
    renderMonsters(ctx, dt);
    renderScorePopups(ctx);
    renderUI(ctx);
    
    if (gameState.levelTransition) {
      renderLevelComplete(ctx);
    }
  }

  function renderMap(ctx) {
    var x, y, cell;
    for(y = 0 ; y < MAP.th ; y++) {
      for(x = 0 ; x < MAP.tw ; x++) {
        cell = tcell(x, y);
        if (cell) {
          ctx.fillStyle = COLORS[cell - 1];
          ctx.fillRect(x * TILE, y * TILE, TILE, TILE);
        }
      }
    }
  }

  function renderPlayer(ctx, dt) {
    ctx.fillStyle = COLOR.YELLOW;
    ctx.fillRect(player.x + (player.dx * dt), player.y + (player.dy * dt), TILE, TILE);
  }

  function renderMonsters(ctx, dt) {
    ctx.fillStyle = COLOR.SLATE;
    var n, max, monster;
    for(n = 0, max = monsters.length ; n < max ; n++) {
      monster = monsters[n];
      if (!monster.dead)
        ctx.fillRect(monster.x + (monster.dx * dt), monster.y + (monster.dy * dt), TILE, TILE);
    }
  }

  function renderTreasure(ctx, frame) {
    ctx.fillStyle   = COLOR.GOLD;
    ctx.globalAlpha = 0.25 + tweenTreasure(frame, 60);
    var n, max, t;
    for(n = 0, max = treasure.length ; n < max ; n++) {
      t = treasure[n];
      if (!t.collected)
        ctx.fillRect(t.x, t.y + TILE/3, TILE, TILE*2/3);
    }
    ctx.globalAlpha = 1;
  }
  
  function renderScorePopups(ctx) {
    ctx.font = 'bold 20px Arial';
    ctx.textAlign = 'center';
    
    for (var i = 0; i < scorePopups.length; i++) {
      var popup = scorePopups[i];
      ctx.globalAlpha = popup.life;
      ctx.fillStyle = COLOR.GOLD;
      ctx.strokeStyle = COLOR.BLACK;
      ctx.lineWidth = 2;
      
      var text = '+' + popup.points;
      ctx.strokeText(text, popup.x, popup.y);
      ctx.fillText(text, popup.x, popup.y);
    }
    ctx.globalAlpha = 1;
  }
  
  function renderUI(ctx) {
    ctx.font = 'bold 18px Arial';
    ctx.textAlign = 'right';
    ctx.lineWidth = 2;
    
    // 右上角UI
    var uiX = width - 20;
    var uiY = 35;
    
    // 总得分
    ctx.fillStyle = COLOR.WHITE;
    ctx.strokeStyle = COLOR.BLACK;
    var scoreText = '总分: ' + gameState.totalScore;
    ctx.strokeText(scoreText, uiX, uiY);
    ctx.fillText(scoreText, uiX, uiY);
    
    // 关卡
    uiY += 25;
    var levelText = '第 ' + gameState.level + ' 关';
    ctx.strokeText(levelText, uiX, uiY);
    ctx.fillText(levelText, uiX, uiY);
    
    // 目标分数
    uiY += 25;
    var targetText = '目标: ' + gameState.levelScore + '/' + gameState.targetScore;
    ctx.fillStyle = gameState.levelScore >= gameState.targetScore ? COLOR.GOLD : COLOR.WHITE;
    ctx.strokeText(targetText, uiX, uiY);
    ctx.fillText(targetText, uiX, uiY);
    
    // 怪物进度
    uiY += 25;
    var monsterText = '怪物: ' + gameState.monstersKilled + '/' + gameState.totalMonsters;
    ctx.fillStyle = gameState.monstersKilled >= gameState.totalMonsters ? COLOR.GOLD : COLOR.WHITE;
    ctx.strokeText(monsterText, uiX, uiY);
    ctx.fillText(monsterText, uiX, uiY);
  }
  
  function renderLevelComplete(ctx) {
    // 半透明遮罩
    ctx.fillStyle = 'rgba(0, 0, 0, 0.7)';
    ctx.fillRect(0, 0, width, height);
    
    // 过关文字
    ctx.font = 'bold 48px Arial';
    ctx.textAlign = 'center';
    ctx.fillStyle = COLOR.GOLD;
    ctx.strokeStyle = COLOR.BLACK;
    ctx.lineWidth = 3;
    
    var text = '第 ' + (gameState.level - 1) + ' 关完成!';
    ctx.strokeText(text, width/2, height/2 - 20);
    ctx.fillText(text, width/2, height/2 - 20);
    
    ctx.font = 'bold 24px Arial';
    ctx.fillStyle = COLOR.WHITE;
    var subText = '准备进入第 ' + gameState.level + ' 关...';
    ctx.strokeText(subText, width/2, height/2 + 30);
    ctx.fillText(subText, width/2, height/2 + 30);
  }

  function tweenTreasure(frame, duration) {
    var half  = duration/2
        pulse = frame%duration;
    return pulse < half ? (pulse/half) : 1-(pulse-half)/half;
  }

  //-------------------------------------------------------------------------
  // SETUP
  //-------------------------------------------------------------------------
  
  function setup(map) {
    var data    = map.layers[0].data,
        objects = map.layers[1].objects,
        n, obj, entity;

    for(n = 0 ; n < objects.length ; n++) {
      obj = objects[n];
      entity = setupEntity(obj);
      switch(obj.type) {
      case "player"   : player = entity; break;
      case "monster"  : monsters.push(entity); break;
      case "treasure" : treasure.push(entity); break;
      }
    }

    cells = data;
  }

  function setupEntity(obj) {
    var entity = {};
    entity.x        = obj.x;
    entity.y        = obj.y;
    entity.dx       = 0;
    entity.dy       = 0;
    entity.gravity  = METER * (obj.properties.gravity || GRAVITY);
    entity.maxdx    = METER * (obj.properties.maxdx   || MAXDX);
    entity.maxdy    = METER * (obj.properties.maxdy   || MAXDY);
    entity.impulse  = METER * (obj.properties.impulse || IMPULSE);
    entity.accel    = entity.maxdx / (obj.properties.accel    || ACCEL);
    entity.friction = entity.maxdx / (obj.properties.friction || FRICTION);
    entity.monster  = obj.type == "monster";
    entity.player   = obj.type == "player";
    entity.treasure = obj.type == "treasure";
    entity.left     = obj.properties.left;
    entity.right    = obj.properties.right;
    entity.start    = { x: obj.x, y: obj.y }
    entity.killed = entity.collected = 0;
    return entity;
  }

  //-------------------------------------------------------------------------
  // THE GAME LOOP
  //-------------------------------------------------------------------------
  
  var counter = 0, dt = 0, now,
      last = timestamp(),
      fpsmeter = new FPSMeter({ decimals: 0, graph: true, theme: 'dark', left: '5px' });
  
  function frame() {
    fpsmeter.tickStart();
    now = timestamp();
    dt = dt + Math.min(1, (now - last) / 1000);
    while(dt > step) {
      dt = dt - step;
      update(step);
    }
    render(ctx, counter, dt);
    last = now;
    counter++;
    fpsmeter.tick();
    requestAnimationFrame(frame, canvas);
  }
  
  document.addEventListener('keydown', function(ev) { return onkey(ev, ev.keyCode, true);  }, false);
  document.addEventListener('keyup',   function(ev) { return onkey(ev, ev.keyCode, false); }, false);

  // 生成第一关开始游戏
  gameState = {
    level: 1,
    totalScore: 0,
    levelScore: 0,
    targetScore: 0,
    monstersKilled: 0,
    totalMonsters: 0,
    isPaused: false,
    levelTransition: false
  };
  
  generateLevel(1);
  frame();

})();
