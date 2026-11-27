const canvas = document.querySelector("#PacManCanvas");
const c = canvas.getContext("2d");

const scoreEl = document.querySelector("#scoreEl");

const statusEl = document.querySelector("#statusEl")

canvas.width = 1080; //window.innerWidth;
canvas.height = 680;//window.innerHeight;
/*console.log(c)*/

class Boundary {
    static width = 40
    static height = 40
    constructor({ position, image }) {
        this.position = position
        this.width = 40
        this.height = 40
        this.image = image
    }
    draw() {
//         c.fillStyle = "blue"
//         c.fillRect(this.position.x, this.position.y, this.width, this.height)
        c.drawImage(this.image, this.position.x, this.position.y, Boundary.width, Boundary.height)
        
    } 
}

class Player{
    constructor({position, velocity}){
        this.position = position
        this.velocity = velocity
        this.radius = 15
        this.radians = 0
        this.openRate = 0.12
        this.rotation = 0
    }
    draw(){
        c.save()
        c.translate(this.position.x, this.position.y)
        c.rotate(this.rotation)
        c.translate(-this.position.x, -this.position.y)
        
        
        
        c.beginPath()
        c.arc(this.position.x, this.position.y, this.radius, this.radians, Math.PI * 2 - this.radians)
        c.lineTo(this.position.x, this.position.y)
        c.fillStyle = "yellow"
        c.fill()
        c.closePath()
        c.restore()
    }
    update(){
        this.draw()
        this.position.x += this.velocity.x
        this.position.x = (this.position.x + canvas.width) % canvas.width   // tunnel
        this.position.y += this.velocity.y
        
        if(this.radians < 0 || this.radians > .75) this.openRate = -this.openRate
            this.radians += this.openRate
    }
}
class Ghost{
    static speed = 2
    constructor({position, velocity, color = "red"}) {
        this.position = position
        this.velocity = velocity
        this.radius = 15
        this.color = color
        this.speed = 2
        this.scared = false
    }
    draw(){
        c.beginPath()
        c.arc(this.position.x, this.position.y, this.radius, 0, Math.PI * 2 )
        c.fillStyle = this.scared ? "blue" : this.color
        c.fill()
        c.closePath()
    }
    // In the middle of a tile: pick a random open direction from the map.
    // Turning back is only allowed when there is no other way.
    steer(){
        const half = Boundary.width / 2
        if ((this.position.x - half) % Boundary.width !== 0 || (this.position.y - half) % Boundary.height !== 0) return
        const col = (this.position.x - half) / Boundary.width
        const row = (this.position.y - half) / Boundary.height
        const open = [[1, 0], [-1, 0], [0, 1], [0, -1]].filter(([dx, dy]) => {
            const tile = map[row + dy][(col + dx + map[0].length) % map[0].length]
            return tile === '.' || tile === 'p' || tile === ' '
        })
        const forward = open.filter(([dx, dy]) => !(dx === -Math.sign(this.velocity.x) && dy === -Math.sign(this.velocity.y)))
        const choices = forward.length ? forward : open
        const [dx, dy] = choices[Math.floor(Math.random() * choices.length)]
        this.velocity.x = dx * this.speed
        this.velocity.y = dy * this.speed
    }
    update(){
        this.draw()
        this.steer()
        this.position.x += this.velocity.x
        this.position.x = (this.position.x + canvas.width) % canvas.width   // tunnel
        this.position.y += this.velocity.y
    }
}
class Pellet{
    constructor({ position }){
        this.position = position
        this.radius = 3
    }
    draw(){
        c.beginPath()
        c.arc(this.position.x, this.position.y, this.radius, 0, Math.PI * 2 )
        c.fillStyle = "white"
        c.fill()
        c.closePath()
    }
}
class PowerUp{
    constructor({ position }){
        this.position = position
        this.radius = 8
    }
    draw(){
        c.beginPath()
        c.arc(this.position.x, this.position.y, this.radius, 0, Math.PI * 2 )
        c.fillStyle = "yellow"
        c.fill()
        c.closePath()
    }
}
const pellets = []
const boundaries = []
const powerUps = []
const ghosts = []

// The ghosts' hideout, in the middle of the centre lane
const HOME = { x: Boundary.width * 13 + Boundary.width / 2, y: Boundary.height * 8 + Boundary.height / 2 }

function spawnGhost(color, delay) {
    setTimeout(() => {
        // don't jump out on top of PacMan: wait until he has moved away
        if (Math.hypot(player.position.x - HOME.x, player.position.y - HOME.y) < Boundary.width * 3) return spawnGhost(color, 500)
        ghosts.push(new Ghost({ position: { ...HOME }, velocity: { x: 0, y: 0 }, color }))
    }, delay)
}
function drawHome() {
    c.strokeStyle = '#ffb8de'
    c.lineWidth = 3
    c.strokeRect(HOME.x - Boundary.width / 2 + 2, HOME.y - Boundary.height / 2 + 2, Boundary.width - 4, Boundary.height - 4)
}

const player = new Player({
    position: {
        x: Boundary.width + (Boundary.width / 2) ,
        y: Boundary.height + (Boundary.height / 2)
    },
    velocity: {
        x: 0,
        y:0
    }
})

const keys = {
    ArrowLeft: {
        pressed: false
    },
    ArrowRight: {
        pressed: false
    },
    ArrowUp: {
        pressed: false
    },
    ArrowDown: {
        pressed: false
    }
    
}
let lastKey = ""
// level and score are carried over to the next level
const progress = JSON.parse(sessionStorage.getItem('pacman-classic') || '{"level":0,"score":0}')
sessionStorage.removeItem('pacman-classic')
const level = progress.level % LEVELS.length
let score = progress.score
scoreEl.innerHTML = score
document.querySelector('#levelEl').innerHTML = level + 1
spawnGhost('red', 2000)
spawnGhost('pink', 6000)
if (level >= 1) spawnGhost('orange', 10000)   // one more ghost per level
if (level >= 2) spawnGhost('cyan', 14000)

const map2 = [
  ['1', '-', '-', '-', '-', '-', '-', '-', '-', '-', '2'],
  ['|', '.', '.', '.', '.', '.', '.', '.', '.', '.', '|'],
  ['|', '.', 'b', '.', '[', '7', ']', '.', 'b', '.', '|'],
  ['|', '.', '.', '.', '.', '_', '.', '.', '.', '.', '|'],
  ['|', '.', '[', ']', '.', '.', '.', '[', ']', '.', '|'],
  ['|', '.', '.', '.', '.', '^', '.', '.', '.', '.', '|'],
  ['|', '.', 'b', '.', '[', '+', ']', '.', 'b', '.', '|'],
  ['|', '.', '.', '.', '.', '_', '.', '.', '.', '.', '|'],
  ['|', '.', '[', ']', '.', '.', '.', '[', ']', '.', '|'],
  ['|', '.', '.', '.', '.', '^', '.', '.', '.', '.', '|'],
  ['|', '.', 'b', '.', '[', '5', ']', '.', 'b', '.', '|'],
  ['|', '.', '.', '.', '.', '.', '.', '.', '.', 'p', '|'],
  ['4', '-', '-', '-', '-', '-', '-', '-', '-', '-', '3']
]


const map = LEVELS[level]


function createImage(src){
    const image = new Image()
    image.src =  src
    return image
}
map.forEach((row, i) => {
  row.forEach((symbol, j) => {
    switch (symbol) {
      case '-':
        boundaries.push(
          new Boundary({
            position: {
              x: Boundary.width * j,
              y: Boundary.height * i
            },
            image: createImage('./images/pipeHorizontal.png')
          })
        )
        break
      case '|':
        boundaries.push(
          new Boundary({
            position: {
              x: Boundary.width * j,
              y: Boundary.height * i
            },
            image: createImage('./images/pipeVertical.png')
          })
        )
        break
      case '1':
        boundaries.push(
          new Boundary({
            position: {
              x: Boundary.width * j,
              y: Boundary.height * i
            },
            image: createImage('./images/pipeCorner1.png')
          })
        )
        break
      case '2':
        boundaries.push(
          new Boundary({
            position: {
              x: Boundary.width * j,
              y: Boundary.height * i
            },
            image: createImage('./images/pipeCorner2.png')
          })
        )
        break
      case '3':
        boundaries.push(
          new Boundary({
            position: {
              x: Boundary.width * j,
              y: Boundary.height * i
            },
            image: createImage('./images/pipeCorner3.png')
          })
        )
        break
      case '4':
        boundaries.push(
          new Boundary({
            position: {
              x: Boundary.width * j,
              y: Boundary.height * i
            },
            image: createImage('./images/pipeCorner4.png')
          })
        )
        break
      case 'b':
        boundaries.push(
          new Boundary({
            position: {
              x: Boundary.width * j,
              y: Boundary.height * i
            },
            image: createImage('./images/block.png')
          })
        )
        break
      case '[':
        boundaries.push(
          new Boundary({
            position: {
              x: j * Boundary.width,
              y: i * Boundary.height
            },
            image: createImage('./images/capLeft.png')
          })
        )
        break
      case ']':
        boundaries.push(
          new Boundary({
            position: {
              x: j * Boundary.width,
              y: i * Boundary.height
            },
            image: createImage('./images/capRight.png')
          })
        )
        break
      case '_':
        boundaries.push(
          new Boundary({
            position: {
              x: j * Boundary.width,
              y: i * Boundary.height
            },
            image: createImage('./images/capBottom.png')
          })
        )
        break
      case '^':
        boundaries.push(
          new Boundary({
            position: {
              x: j * Boundary.width,
              y: i * Boundary.height
            },
            image: createImage('./images/capTop.png')
          })
        )
        break
      case '+':
        boundaries.push(
          new Boundary({
            position: {
              x: j * Boundary.width,
              y: i * Boundary.height
            },
            image: createImage('./images/pipeCross.png')
          })
        )
        break
      case '5':
        boundaries.push(
          new Boundary({
            position: {
              x: j * Boundary.width,
              y: i * Boundary.height
            },
            color: 'blue',
            image: createImage('./images/pipeConnectorTop.png')
          })
        )
        break
      case '6':
        boundaries.push(
          new Boundary({
            position: {
              x: j * Boundary.width,
              y: i * Boundary.height
            },
            color: 'blue',
            image: createImage('./images/pipeConnectorRight.png')
          })
        )
        break
      case '7':
        boundaries.push(
          new Boundary({
            position: {
              x: j * Boundary.width,
              y: i * Boundary.height
            },
            color: 'blue',
            image: createImage('./images/pipeConnectorBottom.png')
          })
        )
        break
      case '8':
        boundaries.push(
          new Boundary({
            position: {
              x: j * Boundary.width,
              y: i * Boundary.height
            },
            image: createImage('./images/pipeConnectorLeft.png')
          })
        )
        break
      case '.':
        pellets.push(
          new Pellet({
            position: {
              x: j * Boundary.width + Boundary.width / 2,
              y: i * Boundary.height + Boundary.height / 2
            }
          })
        )
        break
      case 'p':
        powerUps.push(
          new PowerUp({
            position: {
              x: j * Boundary.width + Boundary.width / 2,
              y: i * Boundary.height + Boundary.height / 2
            }
          })
        )
        break    }
  })
})

function circleCollidesWithRectangle({ circle, rectangle }) {
    const padding = Boundary.width / 2 - circle.radius - 1
    return (
            circle.position.y - circle.radius + circle.velocity.y <= rectangle.position.y + rectangle.height + padding && 
            circle.position.x + circle.radius + circle.velocity.x >= rectangle.position.x - padding && 
            circle.position.y + circle.radius + circle.velocity.y >= rectangle.position.y - padding && 
            circle.position.x - circle.radius + circle.velocity.x <= rectangle.position.x + rectangle.width + padding 
    )
}

let animationId

function animate(){
    animationId = requestAnimationFrame(animate)
    c.clearRect( 0, 0, canvas.width, canvas.height)
    drawHome()

    if ( keys.ArrowLeft.pressed && lastKey === "ArrowLeft" ){
        for (let i = 0; i < boundaries.length; i++){
            const boundary = boundaries[i]
            if (
                circleCollidesWithRectangle({
                    circle: {
                        ...player,
                            velocity: {
                                x:-5,
                                y: 0
                            }
                    },
                    rectangle: boundary
                })
            ) {
                player.velocity.x = 0
                break
            } else { 
                player.velocity.x = -5 
            }
        }
    } else if( keys.ArrowRight.pressed && lastKey === "ArrowRight" ){
        for (let i = 0; i < boundaries.length; i++){
            const boundary = boundaries[i]
            if (
                circleCollidesWithRectangle({
                    circle: {
                        ...player,
                            velocity: {
                                x:5,
                                y: 0
                            }
                    },
                    rectangle: boundary
                })
            ) {
                player.velocity.x = 0
                break
            } else { 
                player.velocity.x = 5 
            }
        }
    } else if( keys.ArrowUp.pressed && lastKey === "ArrowUp" ){
        for (let i = 0; i < boundaries.length; i++){
            const boundary = boundaries[i]
            if (
                circleCollidesWithRectangle({
                    circle: {
                        ...player,
                            velocity: {
                                x: 0,
                                y: -5
                            }
                    },
                    rectangle: boundary
                })
            ) {
                player.velocity.y = 0
                break
            } else { 
                player.velocity.y = -5 
            }
        }
    } else if( keys.ArrowDown.pressed && lastKey === "ArrowDown" ){
        for (let i = 0; i < boundaries.length; i++){
            const boundary = boundaries[i]
            if (
                circleCollidesWithRectangle({
                    circle: {
                        ...player,
                            velocity: {
                                x: 0,
                                y: 5
                            }
                    },
                    rectangle: boundary
                })
            ) {
                player.velocity.y = 0
                break
            } else { 
                player.velocity.y = 5 
            }
        }
    }
        // detect collisions between ghost and player
        //ghost touches player
    for (let i = ghosts.length -1; 0 <= i; i--){
        const ghost = ghosts[i]
        if(
            Math.hypot(
                ghost.position.x - player.position.x,
                ghost.position.y - player.position.y
            ) < 
            ghost.radius + player.radius
        ) {
            if( ghost.scared ){
                ghosts.splice(i, 1)
                spawnGhost(ghost.color, 5000)   // back to the hideout
                score += 50 // get points for killing ghost
            
            } else {
                cancelAnimationFrame(animationId)
                console.log("You Lose!")
                statusEl.style = "visibility:visible;"
                statusEl.innerHTML = "You lose!"
            }
        }
    }
    // win-scenario
    if(pellets.length === 0){
        cancelAnimationFrame(animationId)
        console.log("You WIN!!")
        statusEl.style = "visibility:visible;"
        statusEl.innerHTML = "You Win!"
        if (level + 1 < LEVELS.length) {
            statusEl.innerHTML = `Level ${level + 1} done!`
            statusEl.dataset.next = 'yes'
            setTimeout(() => {
                sessionStorage.setItem('pacman-classic', JSON.stringify({ level: level + 1, score }))
                location.reload()
            }, 2500)
        }
    }
    
    // powerups go
    for (let i = powerUps.length -1; 0 <= i; i--){
        const powerUp = powerUps[i]
        powerUp.draw()
        //player collides with powerUp
        if(
            Math.hypot(
                powerUp.position.x - player.position.x,
                powerUp.position.y - player.position.y
            ) < 
            powerUp.radius + player.radius 
        ) {
            powerUps.splice(i,1)
            //console.log("Power Up!")
            //make ghost scared
            ghosts.forEach(ghost => {
                ghost.scared = true
                setTimeout(() => {
                    ghost.scared = false
                }, 5000)
            })
        }
    }    
    
    // touch pellets here
    for (let i = pellets.length -1; 0 <= i; i--){
        const pellet = pellets[i]
        pellet.draw()
        if(
            Math.hypot(
                pellet.position.x - player.position.x,
                pellet.position.y - player.position.y
            ) < 
            pellet.radius + player.radius 
        ) {
            pellets.splice(i, 1)
            score += 10
            scoreEl.innerHTML = score
            
        }
        
    }

    
    boundaries.forEach( boundary => {
        boundary.draw()
        
        if ( circleCollidesWithRectangle({
           circle: player,
           rectangle: boundary
        }) 
        ) {
            player.velocity.x = 0   
            player.velocity.y = 0
        }
    })
    player.update()
    
    ghosts.forEach(ghost =>{
        ghost.update()
    })
    if (player.velocity.x > 0) player.rotation = 0
    else if (player.velocity.x < 0) player.rotation = Math.PI
    else if (player.velocity.y > 0) player.rotation = Math.PI / 2
    else if (player.velocity.y < 0) player.rotation = Math.PI * 1.5
} // end of animate

animate()


addEventListener('keydown', ({key}) => {
            switch (key){
                case "ArrowLeft":
                    keys.ArrowLeft.pressed = true;
                    lastKey = "ArrowLeft"
                break
                case "ArrowRight":
                    keys.ArrowRight.pressed = true;
                    lastKey = "ArrowRight"
                break
                case "ArrowUp":
                    keys.ArrowUp.pressed = true;
                    lastKey = "ArrowUp"
                break
                case "ArrowDown":
                    keys.ArrowDown.pressed = true;
                    lastKey = "ArrowDown"
                break
            }
                
})
addEventListener('keyup', ({key}) => {
            switch (key){
                case "ArrowLeft":
                    keys.ArrowLeft.pressed = false;
                break
                case "ArrowRight":
                    keys.ArrowRight.pressed = false;
                break
                case "ArrowUp":
                    keys.ArrowUp.pressed = false;
                break
                case "ArrowDown":
                    keys.ArrowDown.pressed = false;
                break
            }
                
})

// when the game is over: Enter, Space, R or a click starts a new one
const gameOver = () => statusEl.style.visibility === 'visible' && !statusEl.dataset.next
addEventListener('keydown', ({key}) => {
    if (gameOver() && ['Enter', ' ', 'r', 'R'].includes(key)) location.reload()
})
addEventListener('click', () => { if (gameOver()) location.reload() })
