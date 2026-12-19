classDiagram
    direction LR

    class User {
        +int id
        +String name
        +String phone
        +String passwordHash
        +String photo
        +String status
        +String mode
        +double walletBalance
        +double heldBalance
        +double /rating
        +register() void
        +login() boolean
        +verifyOtp(code) boolean
        +resetPassword() void
        +updateProfile() void
        +switchMode() void
        +changePassword(current, new) void
        +changePhone(newPhone) void
        +logoutAllDevices() void
        +deleteAccount() void
        +requestTopUp(amount, cliqRef, proof) void
        +requestWithdrawal(amount, cliqAlias) void
    }

    class DriverProfile {
        +String status
        +String plateNumber
        +String vehicleModel
        +String vehicleColor
        +String vehicleType
        +int seatCapacity
        +Date reverificationDate
        +Vehicle pendingVehicle
        +applyAsDriver() void
        +submitRenewal() void
        +changeVehicle() void
    }

    class DriverDocument {
        +int id
        +String type
        +String file
        +Date expiryDate
        +String status
        +approve() void
        +reject(reason) void
    }

    class Ride {
        +int id
        +Location start
        +Location end
        +List~Location~ stops
        +Route route
        +DateTime departureAt
        +int seats
        +int seatsAvailable
        +double ratePerKm
        +double actualKm
        +String status
        +String cancelledBy
        +create() void
        +edit() void
        +start() void
        +end() void
        +cancel(reason) void
        +calculateFares() void
    }

    class Booking {
        +int id
        +Location pickup
        +Location dropoff
        +double plannedKm
        +String status
        +String paymentMethod
        +String paymentStatus
        +double /fareMin
        +double /fareMax
        +double fare
        +DateTime acceptedAt
        +DateTime arrivedAt
        +int driverRating
        +String driverReview
        +int passengerRating
        +String passengerReview
        +request() void
        +accept() void
        +reject(reason) void
        +cancel(reason) void
        +markStage(stage) void
        +pay(method) void
        +confirmCash() void
        +rate(stars, review) void
    }

    class Message {
        +int id
        +String text
        +DateTime sentAt
        +send() void
    }

    class WalletTransaction {
        +int id
        +String type
        +double amount
        +String status
        +String cliqReference
        +String proof
        +DateTime createdAt
        +approve() void
        +reject(reason) void
        +reverse(reason) void
    }

    class SupportTicket {
        +int id
        +String category
        +String priority
        +String description
        +String evidence
        +String status
        +String resolution
        +submit() void
        +merge(ticket) void
        +resolve(resolution) void
    }

    class Admin {
        +int id
        +String username
        +String passwordHash
        +String role
        +boolean isActive
        +login() boolean
        +manageUser(user, action) void
        +forceCancelRide(ride, reason) void
        +updateSettings() void
        +generateReport(type, period) void
        +sendBroadcast() void
        +manageAdmins(admin, action) void
    }

    class AuditLog {
        +int id
        +String action
        +String target
        +String reason
        +DateTime createdAt
    }

    class Setting {
        +String key
        +String value
    }

    User "1" --> "0..1" DriverProfile : becomes
    DriverProfile "1" --> "1..*" DriverDocument : submits
    DriverProfile "1" --> "0..*" Ride : offers
    User "1" --> "0..*" Booking : books
    Ride "1" --> "0..*" Booking : has
    Booking "1" --> "0..*" Message : chat
    User "1" --> "0..*" Message : sends
    User "1" --> "0..*" WalletTransaction : owns
    Booking "0..1" --> "0..*" WalletTransaction : generates
    Ride "0..1" --> "0..*" WalletTransaction : commission
    User "1" --> "0..*" SupportTicket : submits
    Booking "0..1" --> "0..*" SupportTicket : about
    Ride "0..1" --> "0..*" SupportTicket : flags
    Admin "0..1" --> "0..*" DriverDocument : reviews
    Admin "0..1" --> "0..*" WalletTransaction : processes
    Admin "0..1" --> "0..*" SupportTicket : resolves
    Admin "1" --> "0..*" AuditLog : records
    Admin "1" --> "0..*" Setting : updates